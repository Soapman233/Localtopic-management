"""命题工作流的只读边界、历史快照与导出服务回归。"""
# ---------------------------------------------------------------------------
# title: 命题工作流内核回归
# description: 在临时库验证物理只读、迁移恢复、版本状态和预览导出准入。
# author: 待补充
# version: 0.1.0
# category: 测试
# ---------------------------------------------------------------------------

import hashlib
import shutil
import sqlite3
from unittest import mock

from fastapi.testclient import TestClient
from bank import paper
from tests.test_auth import AuthApiBase
from tests.test_webui_api import ApiTestBase
from webui import db
from webui.__main__ import migrate_database
from webui.app import app
from webui.services import export_svc


class TestWorkflowKernel(ApiTestBase):
    def new_paper(self):
        pid = paper.create_paper(self.conn, "内核验收")["id"]
        paper.add_questions(self.conn, pid, [1, 2])
        return pid

    def test_readonly_and_write_connections(self):
        path = self.dir / "物理 # 50%.db"
        shutil.copyfile(self.db_path, path)
        before = hashlib.sha256(path.read_bytes()).digest()
        with db.read_conn(path) as conn:
            self.assertEqual(conn.execute("PRAGMA foreign_keys").fetchone()[0], 1)
            self.assertEqual(conn.execute("PRAGMA busy_timeout").fetchone()[0], 5000)
            self.assertEqual(conn.execute("SELECT count(*) FROM questions").fetchone()[0], 3)
            for sql in ("CREATE TABLE denied(id)", "INSERT INTO labels(namespace,name) VALUES ('x','y')"):
                with self.assertRaisesRegex(sqlite3.OperationalError, "readonly"):
                    conn.execute(sql)
        self.assertEqual(hashlib.sha256(path.read_bytes()).digest(), before)
        absent = self.dir / "不存在.db"
        with self.assertRaises(sqlite3.OperationalError), db.read_conn(absent):
            self.fail("不应打开缺失的题库")
        self.assertFalse(absent.exists())
        with db.write_txn(path) as conn:
            conn.execute("CREATE TABLE allowed(id)")
            conn.execute("INSERT INTO allowed VALUES (42)")
        with db.read_conn(path) as conn:
            self.assertEqual(conn.execute("SELECT id FROM allowed").fetchone()[0], 42)

    def test_factory_diagnoses_legacy_schema_until_launcher_migrates(self):
        self.conn.execute("ALTER TABLE question_versions DROP COLUMN note")
        self.conn.commit()
        before = hashlib.sha256(self.db_path.read_bytes()).digest()
        self._assert_envelope(self.client.get("/api/questions/1/versions"), status=503, code=50303)
        self._assert_envelope(self.client.get("/api/questions/1/versions/1"), status=503, code=50303)
        self.assertEqual(hashlib.sha256(self.db_path.read_bytes()).digest(), before)
        self.conn.execute("ALTER TABLE questions DROP COLUMN answer")
        self.conn.commit()
        before = hashlib.sha256(self.db_path.read_bytes()).digest()
        message = self._assert_envelope(self.client.get("/api/papers"), status=503, code=50303)["message"]
        self.assertIn("python -m webui", message)
        self.assertEqual(hashlib.sha256(self.db_path.read_bytes()).digest(), before)
        changed = migrate_database(self.db_path)
        self.assertIn("questions.answer", changed)
        self.assertIn("question_versions.note", changed)
        self._assert_envelope(self.client.get("/api/papers"))
        self._assert_envelope(self.client.get("/api/questions/1/versions"))
        self.assertEqual(migrate_database(self.db_path), [])

    def test_empty_snapshot_has_item_diagnostics_in_every_mode(self):
        pid = self.new_paper()
        item = self.conn.execute("SELECT min(id) FROM paper_questions WHERE paper_id=?", (pid,)).fetchone()[0]
        self.assertEqual(self.conn.execute("UPDATE paper_questions SET snapshot_json=NULL WHERE id=?", (item,)).rowcount, 1)
        self.conn.commit()
        before = hashlib.sha256(self.db_path.read_bytes()).digest()
        client = TestClient(app, raise_server_exceptions=False)
        for mode in paper.ANSWER_MODES:
            params = {"answer_mode": mode}
            data = self._assert_envelope(self.client.get(f"/api/papers/{pid}/export-data", params=params))["data"]
            issue = next(i for i in data["diagnostics"]["issues"] if i["item_id"] == item)
            self.assertIn("缺少可读的锁定快照", issue["message"])
            for operation in ("preview", "export"):
                self._assert_envelope(client.post(f"/api/papers/{pid}/{operation}", json=params),
                                      code=40904, status=409)
        detail = self._assert_envelope(self.client.get(f"/api/papers/{pid}"))["data"]
        self.assertEqual(detail["items"][0]["snapshot"], {})
        self.assertEqual(hashlib.sha256(self.db_path.read_bytes()).digest(), before)

    def test_filtered_list_and_detail_agree_after_actual_version_change(self):
        pid = self.new_paper()
        other = self.new_paper()
        self._assert_envelope(self.client.put("/api/questions/1", json={"patch": {"answer": "新答案"}}))
        self.assertEqual(self.conn.execute("SELECT version FROM questions WHERE id=1").fetchone()[0], 2)
        detail = self._assert_envelope(self.client.get(f"/api/papers/{pid}"))["data"]
        listing = self._assert_envelope(self.client.get("/api/papers"))["data"]
        self.assertEqual([item["stale"] for item in detail["items"]], [True, False])
        self.assertEqual({p["id"]: p["stale_count"] for p in listing}, {pid: 1, other: 1})
        self.assertEqual(self._assert_envelope(self.client.get("/api/papers?subject=未知"))["data"], [])
        url = f"/api/papers/{pid}/refresh-snapshots"
        skipped = self._assert_envelope(self.client.post(url))["data"]
        self.assertEqual(skipped["skipped_version_changed"], 1)
        updated = self._assert_envelope(self.client.post(url + "?force=true"))["data"]
        self.assertEqual((updated["refreshed"], updated["skipped_version_changed"]), (2, 0))
        detail = self._assert_envelope(self.client.get(f"/api/papers/{pid}"))["data"]
        self.assertEqual(detail["items"][0]["snapshot"]["answer"], "新答案")
        self.assertEqual(detail["items"][0]["question_version"], 2)
        self.assertFalse(any(item["stale"] for item in detail["items"]))
        old = self._assert_envelope(self.client.get(f"/api/papers/{other}"))["data"]["items"][0]
        self.assertEqual((old["snapshot"]["answer"], old["question_version"], old["stale"]), ("B", 1, True))
        updated_list = self._assert_envelope(self.client.get("/api/papers"))["data"]
        self.assertEqual({p["id"]: p["stale_count"] for p in updated_list}, {pid: 0, other: 1})

    def test_preview_and_export_agree_before_job_submission(self):
        pid = self.new_paper()
        for target, body, status, code in ((99999, {}, 404, 40402),
                                           (pid, {"template": "无效"}, 400, 40003),
                                           (pid, {"answer_mode": "无效"}, 400, 40003)):
            for op in ("preview", "export"):
                self._assert_envelope(self.client.post(f"/api/papers/{target}/{op}", json=body),
                                      status=status, code=code)
        with mock.patch.object(export_svc, "_ensure_editor_sdk"), mock.patch.object(
                export_svc, "_office_available", side_effect=[True, False]), mock.patch.object(
                export_svc, "get_manager") as jobs:
            jobs.return_value.submit.return_value = "测试作业"
            preview = self._assert_envelope(self.client.post(f"/api/papers/{pid}/preview"))["data"]
            export = self._assert_envelope(self.client.post(
                f"/api/papers/{pid}/export", json={"formats": ["pdf"]}))["data"]
            self.assertEqual(preview["content_digest"], export["content_digest"])
            self.assertEqual(preview["key"], export["key"])
            self.assertEqual(export["formats"], ["docx"])
            self.assertTrue(export["warnings"])
            self.assertEqual(jobs.return_value.submit.call_count, 2)


class TestRefreshPermission(AuthApiBase):
    def test_viewer_cannot_adopt_versions(self):
        token = self._token_for("读者", "pw", "viewer")
        res = self.client.post("/api/papers/99/refresh-snapshots?force=true", headers=self._hdr(token))
        self.assertEqual((res.status_code, res.json()["code"]), (403, 40301))

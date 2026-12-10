"""用临时库和真实源文档检验蓝图的只读试配、内容门禁和整卷事务。"""
# ---------------------------------------------------------------------------
# title: 命题蓝图领域与接口测试
# description: 核实分学科试配、旧请求兼容、快照确认、回滚、幂等和线上权限。
# author: 待补充
# version: 0.1.0
# category: 测试、Web界面
# ---------------------------------------------------------------------------

import hashlib
import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from threading import Barrier
from uuid import uuid4

from bank import blueprints, db as bank_db
from webui import db as web_db
from tests.test_auth import AuthApiBase
from tests.test_webui_api import ApiTestBase


def blueprint():
    return {"title": "  单元练习 ", "seed": "stable", "sections": [
        {"qtype": "选择题", "count": 2, "score": 2, "require_answer": True},
        {"qtype": "填空题", "count": 1, "score": 3, "require_answer": False},
    ]}


class TestBlueprint(ApiTestBase):
    def setUp(self):
        super().setUp()
        self.conn.execute("UPDATE questions SET qtype=' 填空题　' WHERE id=2")
        self.conn.commit()

    def counts(self):
        names = ["papers", "paper_sections", "paper_questions", "question_versions"]
        return tuple(self.conn.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0] for name in names)

    def request(self, spec=None):
        spec = spec or blueprint()
        result = blueprints.preview(self.conn, spec)
        return {"blueprint": spec, "request_id": str(uuid4()), "preview_digest": result["preview_digest"]}

    def post(self, action, data, *, status=200, code=0):
        res = self.client.post("/api/blueprints/" + action, json=data)
        return self._assert_envelope(res, code=code, status=status)["data"]

    def test_readonly_preview_and_old_editor(self):
        spec = blueprint()
        before = hashlib.sha256(self.db_path.read_bytes()).digest()
        with closing(bank_db.connect_readonly(self.db_path)) as conn:
            plan = blueprints.preview(conn, spec)
        self.assertEqual(self.post("preview", spec), plan)
        options = self._assert_envelope(self.client.get("/api/blueprints/options"))["data"]
        self.assertEqual(options, {"qtypes": [{"qtype": "填空题", "count": 1}, {"qtype": "选择题", "count": 2}]})
        self.assertEqual(hashlib.sha256(self.db_path.read_bytes()).digest(), before)
        self.assertTrue(plan["ready"])
        self.assertEqual((plan["requested_count"], plan["selected_count"], plan["total_score"]), (3, 3, 7))
        self.assertEqual([s["candidate_count"] for s in plan["sections"]], [2, 1])
        result = self.post("create", self.request(spec))
        self.assertFalse(result["replayed"])
        paper = self._assert_envelope(self.client.get(f"/api/papers/{result['paper_id']}"))["data"]
        self.assertEqual([s["name"] for s in paper["sections"]], ["选择题", "填空题"])
        self.assertEqual(paper["title"], "单元练习")
        expected = [i for sec in plan["sections"] for i in sec["items"]]
        self.assertEqual([(i["seq"], i["question_id"], i["question_version"]) for i in paper["items"]],
                         [(n, i["question_id"], i["version"]) for n, i in enumerate(expected, 1)])
        self.assertEqual([i["score"] for i in paper["items"]], [2, 2, 3])
        for item, planned in zip(paper["items"], expected):
            self.assertEqual(item["snapshot"]["text"], planned["excerpt"])
            self.assertEqual(item["snapshot"]["source"]["file_name"], planned["source_name"])

    def test_shortage_unicode_and_zero_pool(self):
        self.conn.execute("UPDATE questions SET qtype=NULL, answer='　' WHERE id=1")
        self.conn.execute("UPDATE questions SET qtype='　', answer='' WHERE id=2")
        self.conn.execute("UPDATE questions SET qtype='未分类', answer=NULL WHERE id=3")
        self.conn.commit()
        spec = blueprint()
        spec["sections"][0]["qtype"] = "未分类"
        opts = self._assert_envelope(self.client.get("/api/blueprints/options"))["data"]
        self.assertEqual(opts, {"qtypes": [{"qtype": "未分类", "count": 3}]})
        plan = self.post("preview", spec)
        self.assertFalse(plan["ready"])
        self.assertEqual([(s["candidate_count"], s["shortage"]) for s in plan["sections"]], [(0, 2), (0, 1)])
        before = self.counts()
        self.assertEqual(self.post("create", self.request(spec), status=409, code=40907), plan)
        self.assertEqual(self.counts(), before)
        spec["sections"] = [dict(spec["sections"][0], require_answer=False, count=2, score=0.29)]
        plan = self.post("preview", spec)
        self.assertTrue(plan["ready"])
        self.assertEqual(plan["total_score"], 0.58)
        orderings = set()
        for seed in ["stable", "4", "5", "6"]:
            plan = self.post("preview", dict(spec, seed=seed))
            orderings.add(tuple(i["question_id"] for i in plan["sections"][0]["items"]))
        self.assertGreater(len(orderings), 1)

    def test_subject_options_quota_create_and_replay(self):
        from tests.export_source_fixture import materialize_source

        self.conn.execute("UPDATE source_files SET subject='数学' WHERE id=2")
        self.conn.execute("UPDATE questions SET source_id=2 WHERE id=3")
        materialize_source(self.conn, 2)
        opts = self.client.get("/api/blueprints/options", params={"subject": "　数学 "})
        self.assertEqual(self._assert_envelope(opts)["data"]["qtypes"], [{"qtype": "选择题", "count": 1}])
        self.assertEqual(blueprints.options(self.conn, "语文")["qtypes"], [])
        spec = dict(blueprint(), subject="数学")
        spec["sections"] = spec["sections"][:1]
        before = self.counts()
        shortage = self.post("create", self.request(spec), status=409, code=40907)
        self.assertEqual(shortage["sections"][0]["shortage"], 1)
        self.assertEqual(self.counts(), before)
        spec["sections"][0]["count"] = 1
        request = self.request(spec)
        paper_id = self.post("create", request)["paper_id"]
        actual = self.conn.execute(
            "SELECT p.subject, pq.question_id, s.subject FROM papers p JOIN paper_questions pq ON pq.paper_id=p.id"
            " JOIN questions q ON q.id=pq.question_id JOIN source_files s ON s.id=q.source_id WHERE p.id=?", (paper_id,))
        self.assertEqual([tuple(row) for row in actual], [("数学", 3, "数学")])
        self.assertEqual(self.post("create", request), {"paper_id": paper_id, "replayed": True})
        self.post("create", dict(request, blueprint=dict(spec, subject="物理")), status=409, code=40909)
        # 在另一批来源重标后，数量仍足额，但确认时必须匹配最新题号与来源。
        fresh = self.request(spec)
        self.conn.execute("UPDATE source_files SET subject=CASE id WHEN 1 THEN '数学' ELSE '物理' END")
        self.conn.commit()
        self.post("create", fresh, status=409, code=40908)
        self.assertEqual(self.counts()[0], before[0] + 1)

    def test_rejects_invalid_explicit_subject(self):
        for value in [None, 17, "", "　", "科" * 81]:
            self.post("preview", dict(blueprint(), subject=value), status=400, code=40010)
        raw = json.dumps(dict(blueprint(), subject="\ud800"))
        self._assert_envelope(self.client.post("/api/blueprints/preview", content=raw), status=400, code=40010)
        self._assert_envelope(self.client.get("/api/blueprints/options?subject="), status=400, code=40010)

    def test_excerpt_formulas_follow_visible_snapshot_tokens(self):
        spec = blueprint()
        self.conn.executemany(
            "INSERT INTO formulas(question_id, source_id, fid, seq, kind, status, latex, needs_review)"
            " VALUES (1, 1, ?, ?, 'omml', 'OK', ?, 0)",
            [("F2", 2, "2x"), ("F3", 3, "answer"), ("F4", 4, None)])
        self.conn.commit()
        latex1 = self.conn.execute("SELECT latex FROM formulas WHERE fid='F1' AND question_id=1").fetchone()[0]
        def check(text, expected_text, expected_formulas):
            changed = self.conn.execute(
                "UPDATE question_versions SET text=? WHERE question_id=1 AND version=1", (text,))
            self.assertEqual(changed.rowcount, 1)
            self.conn.commit()
            plan = self.post("preview", spec)
            item = next(i for i in plan["sections"][0]["items"] if i["question_id"] == 1)
            self.assertEqual(item["excerpt"], expected_text)
            self.assertEqual(item.get("excerpt_formulas", []), expected_formulas)

        stem = "先⟦F2⟧再⟦F1⟧与⟦F2⟧，空式⟦F4⟧与缺式⟦F5⟧"
        check(stem + "【答案】⟦F3⟧", stem, [
            {"fid": "F2", "latex": "2x"}, {"fid": "F1", "latex": latex1}, {"fid": "F4", "latex": None}])
        for length in (157, 158, 159):
            with self.subTest(prefix_length=length):
                check("题" * length + "⟦F2⟧", "题" * length, [])
        check("题" * 156 + "⟦F2⟧。", "题" * 156 + "⟦F2⟧", [{"fid": "F2", "latex": "2x"}])
        check("普通题干", "普通题干", [])
        check("【详解】⟦F3⟧", "", [])

    def test_strict_request_validation(self):
        spec = blueprint()
        row = spec["sections"][0]
        for payload in [[], None, {}, dict(spec, title="　"), dict(spec, seed="a/b"),
                        dict(spec, extra=1), dict(spec, sections=[row, row]),
                        dict(spec, sections=[dict(row, count=100), spec["sections"][1]])]:
            with self.subTest(payload=payload):
                self.post("preview", payload, status=400, code=40010)
        for changed in [dict(count=True), dict(count=1.0), dict(count=101), dict(count=0),
                        dict(score=True), dict(score="2"), dict(score=100.01), dict(score=0.001),
                        dict(require_answer=1), dict(qtype="　"), dict(extra=2)]:
            with self.subTest(changed=changed):
                self.post("preview", dict(spec, sections=[dict(row, **changed)]), status=400, code=40010)
        raw = json.dumps(spec).replace('"score": 2,', '"score": 2.0000000000000000000001,')
        self.assertIn("2.0000000000000000000001", raw)
        res = self.client.post("/api/blueprints/preview", content=raw, headers={"Content-Type": "application/json"})
        self._assert_envelope(res, status=400, code=40010)
        for changed in [dict(request_id="1"), dict(preview_digest="A"*64), dict(foo=True)]:
            self.post("create", dict(self.request(), **changed), status=400, code=40010)

    def test_selected_version_and_content_change_invalidates(self):
        for assignment in ["version=version+1", "analysis='新解析'"]:
            request = self.request()
            self.assertEqual(self.conn.execute(f"UPDATE questions SET {assignment} WHERE id=2").rowcount, 1)
            self.conn.commit()
            before = self.counts()
            plan = self.post("create", request, status=409, code=40908)
            self.assertNotEqual(plan["preview_digest"], request["preview_digest"])
            self.assertEqual(self.counts(), before)

    def test_content_check_blocks_and_rolls_back(self):
        request = self.request()
        (self.dir / "fixture-source-1.docx").unlink()
        self.assertFalse((self.dir / "fixture-source-1.docx").exists())
        before = self.counts()
        diag = self.post("create", request, status=409, code=40904)
        self.assertGreater(diag["blocker_count"], 0)
        self.assertEqual(self.counts(), before)

    def test_mid_insert_fault_rolls_back_and_retry_works(self):
        self.conn.execute("DELETE FROM question_versions WHERE question_id IN (1,2,3)")
        self.conn.commit()
        before = self.counts()
        trigger_calls = []
        self.conn.create_function("blueprint_tripwire", 1, lambda seq: trigger_calls.append(seq))
        self.conn.execute("CREATE TEMP TRIGGER stop_second BEFORE INSERT ON paper_questions WHEN NEW.seq=2 "
                          "BEGIN SELECT blueprint_tripwire(NEW.seq); SELECT RAISE(ABORT, 'stop-second'); END")
        self.conn.execute("BEGIN IMMEDIATE")
        self.conn.execute("UPDATE questions SET section='前序写入' WHERE id=1")
        request = self.request()
        with self.assertRaisesRegex(sqlite3.IntegrityError, "stop-second"):
            blueprints.create(self.conn, request)
        self.assertEqual(trigger_calls, [2])
        self.assertEqual(self.counts(), before)
        self.assertEqual(self.conn.execute("SELECT section FROM questions WHERE id=1").fetchone()[0], "前序写入")
        self.conn.execute("DROP TRIGGER stop_second")
        self.conn.commit()
        self.assertFalse(self.post("create", request)["replayed"])
        self.assertEqual(self.counts(), (1, 2, 3, 3))

    def test_concurrent_confirmation_then_changed_or_deleted_replay(self):
        request = self.request()
        barrier = Barrier(2)
        def confirm():
            with closing(web_db.connect_write(self.db_path)) as conn:
                barrier.wait(timeout=5)
                result = blueprints.create(conn, request)
                conn.commit()
                return result
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(confirm) for _ in range(2)]
            results = [future.result(timeout=15) for future in futures]
        self.assertEqual(sorted(r["replayed"] for r in results), [False, True])
        paper_id = results[0]["paper_id"]
        self.assertEqual(results[1]["paper_id"], paper_id)
        self.assertEqual(self.counts(), (1, 2, 3, 3))
        self.conn.execute("UPDATE questions SET version=version+1 WHERE id=2")
        self.conn.commit()
        self.assertEqual(self.post("create", request), {"paper_id": paper_id, "replayed": True})
        self.post("create", dict(request, blueprint=dict(blueprint(), title="新卷")), status=409, code=40909)
        self._assert_envelope(self.client.delete(f"/api/papers/{paper_id}?force=true"))
        self.post("create", request, status=409, code=40909)
        self.assertEqual(self.counts(), (0, 0, 0, 3))
        self.assertIsNone(self.conn.execute("SELECT paper_id FROM blueprint_requests").fetchone()[0])


class TestBlueprintAuth(AuthApiBase):
    def test_viewer_can_preview_but_cannot_create(self):
        token = self._token_for("viewer", "viewer-secret", "viewer")
        headers = self._hdr(token)
        res = self.client.post("/api/blueprints/preview", json=blueprint(), headers=headers)
        self.assertEqual(res.status_code, 200, res.text)
        plan = res.json()["data"]
        self.assertEqual(plan["selected_count"], 0)
        req = dict(blueprint=blueprint(), preview_digest=plan["preview_digest"], request_id=str(uuid4()))
        denied = self.client.post("/api/blueprints/create", json=req, headers=headers)
        self.assertEqual((denied.status_code, denied.json()["code"]), (403, 40301))
        with closing(bank_db.connect_readonly(self.db_path)) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM papers").fetchone()[0], 0)

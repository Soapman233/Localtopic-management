"""用隔离库验证本机网页原卷接入和重复提交。"""
# ---------------------------------------------------------------------------
# title: 网页原卷导入测试
# description: 用隔离库核验本机上传、确认、重试、目标变化及异常清理。
# author: 待补充
# version: 0.1.0
# category: 测试
# ---------------------------------------------------------------------------

from contextlib import closing
from hashlib import sha256
import io
from pathlib import Path
from tempfile import TemporaryDirectory
import time
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from fastapi.testclient import TestClient

from bank import db, edit
from webui import config
from webui.app import create_app
from webui.services import source_import as service


def paper_bytes(body):
    buffer = io.BytesIO()
    with ZipFile(buffer, "w") as archive:
        archive.writestr("word/document.xml", body)
    return buffer.getvalue()


class WebSourceImportTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.database = Path(temp.name) / "数学资料" / "题库.db"
        self.database.parent.mkdir()
        self.target = patch.object(config, "get_db_path", return_value=self.database)
        self.target_mock = self.target.start()
        self.addCleanup(self.target.stop)
        with closing(db.connect(self.database)):
            pass
        self.host = "http://127.0.0.1:8720"
        with patch.dict("os.environ", QB_EDITION="local", QB_AUTH_TOKEN=""):
            self.app = create_app()
        self.client = TestClient(self.app, base_url=self.host, client=("127.0.0.1", 50110))
        self.addCleanup(self.client.close)
        self.data = paper_bytes('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                                '<w:body><w:p><w:r><w:t>一、填空题</w:t></w:r></w:p>'
                                '<w:p><w:r><w:t>1．独立来源测试</w:t></w:r></w:p></w:body></w:document>')

    def post(self, name="自拟卷.DOCX", content=None, fields=None):
        return self.client.post("/api/sources/import", headers={"origin": self.host},
                                data={"confirm": "true", "expected_db": str(self.database)} if fields is None else fields,
                                files={"file": (name, self.data if content is None else content)})

    def result(self, response):
        self.assertEqual(response.status_code, 200, response.text)
        job_id = response.json()["data"]["job_id"]
        for _ in range(150):
            job = self.client.get(f"/api/jobs/{job_id}").json()["data"]
            if job["status"] in ("done", "error"):
                return job
            time.sleep(.025)
        self.fail("任务超时")

    def test_import_retains_original_preserves_edits_and_retries(self):
        job = self.result(self.post())
        self.assertEqual(job["status"], "done", job)
        result = job["result"]
        self.assertEqual((result["status"], result["new_count"], result["stored_count"]), ("imported", 1, 1))
        with closing(db.connect(self.database)) as conn:
            source = conn.execute("SELECT * FROM source_files").fetchone()
            self.assertEqual(source["id"], result["source_id"])
            self.assertIsNone(source["subject"])
            self.assertEqual(sha256(Path(source["path"]).read_bytes()).hexdigest(), source["sha256"])
            self.assertEqual(self.data, Path(source["path"]).read_bytes())
            edit.save_question(conn, 1, {"text": "1．教师补充的文字"})
            conn.commit()
        self.assertEqual(self.result(self.post(content=paper_bytes("broken xml")))["error_code"], 40011)
        self.assertEqual(self.post(content=b"broken zip").json()["code"], 40011)
        repeated = self.result(self.post())["result"]
        self.assertEqual((repeated["source_id"], repeated["status"], repeated["new_count"], repeated["stored_count"]),
                         (result["source_id"], "existing", 0, 1))
        with closing(db.connect_readonly(self.database)) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM source_files").fetchone()[0], 1)
            self.assertEqual(conn.execute("SELECT text FROM questions").fetchone()[0], "1．教师补充的文字")

    def test_fields_and_sizes(self):
        for name in ("试卷.txt", "~$卷.docx", "x/y.docx", "CON.docx", "C:\\材料\\卷.docx"):
            with self.subTest(name=name):
                self.assertEqual(self.post(name=name).json()["code"], 40011)
        self.assertEqual(self.post(content=b"").json()["code"], 40011)
        self.assertEqual(self.post(fields={"expected_db": str(self.database)}).json()["code"], 40903)
        self.assertEqual(self.post(fields={"confirm": "true", "expected_db": "旧库"}).json()["code"], 40910)
        self.assertEqual(self.post(fields={"confirm": "true", "expected_db": str(self.database), "path": "x"}).json()["code"], 40011)
        with patch.object(service, "FILE_LIMIT", len(self.data)):
            self.assertEqual(self.post(content=self.data + b"x").status_code, 413)
            self.assertEqual(self.result(self.post())["status"], "done")

    def test_instance_origin_and_client_verified_before_parsing(self):
        for headers in ({}, {"origin": "null"}, {"origin": self.host + ":7"}, {"origin": "http://127.0.0.1:8721"},
                        {"origin": "http://localhost:8720"}, {"origin": "http://school.example", "host": "school.example"}):
            with self.subTest(headers=headers):
                self.assertEqual(self.client.post("/api/sources/import", headers=headers).json()["code"], 40301)
        with TestClient(self.app, base_url=self.host, client=("192.0.2.1", 50110)) as lan:
            self.assertEqual(lan.post("/api/sources/import", headers={"origin": self.host}).json()["code"], 40301)
        with patch.dict("os.environ", QB_EDITION="online", QB_AUTH_TOKEN="web-import-test"):
            online = create_app()
        with TestClient(online, base_url=self.host, client=("127.0.0.1", 50110)) as client:
            headers = {"origin": self.host, "authorization": "Bearer web-import-test"}
            self.assertEqual(client.post("/api/sources/import", headers=headers).json()["code"], 40301)

    def test_worker_rechecks_target_and_cleans_staging(self):
        expected = self.database
        other = expected.with_name("另一个库.db")
        staged = {}
        def enqueue(kind, fn, **kwargs):
            self.assertEqual(kind, "source_import")
            staged.update(fn=fn, kwargs=kwargs)
            return "queued"
        with patch.object(service.jobs.get_manager(), "submit", side_effect=enqueue):
            self.assertEqual(self.post().json()["data"], {"job_id": "queued"})
        staging = Path(staged["kwargs"]["staging"].name)
        self.assertTrue((staging / "自拟卷.DOCX").is_file())
        self.target_mock.return_value = other
        with self.assertRaises(service.TargetChanged):
            staged["fn"](**staged["kwargs"])
        self.assertFalse(staging.exists())
        self.assertFalse(other.exists())
        with closing(db.connect_readonly(expected)) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM source_files").fetchone()[0], 0)

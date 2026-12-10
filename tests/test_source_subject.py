"""用临时库核对来源归属识别、影响确认与清空。"""
# ---------------------------------------------------------------------------
# title: 来源学科回归
# description: 验证学科证据、歧义、物理规则边界和教师确认、改科及清空。
# author: 待补充
# version: 0.1.0
# category: 测试
# ---------------------------------------------------------------------------

import json
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from bank import db, edit, enrich, importer, metadata
from tests.test_enrich import _q, _write_fixture
from tests.test_webui_api import ApiTestBase


class SubjectRecognition(unittest.TestCase):
    def test_evidence_and_ambiguous_sources(self):
        for name, title, path, expected in (
            ("周测", "", "", None),
            ("地理英语联合卷", "", "数学", None),
            ("周测", "1．英语的某个单词是", "", None),
            ("周测", "以下关于物理的说法，正确的是？", "", None),
            ("物理周测", "英语周测", "美术", "物理"),
            ("周测", "高中语文周测", "美术", "语文"),
            ("周测", "", "资料/信息技术/周测.docx", "信息技术"),
        ):
            with self.subTest(name=name, title=title, path=path):
                self.assertEqual(metadata.detect_subject(name, title, path), expected)

    def test_physics_grade_fallback(self):
        for subject, expected in [("数学", None), ("", None), ("物理", "九年级上册")]:
            with self.subTest(subject=subject):
                self.assertEqual(metadata.extract(f"苏科版{subject}13.2")["grade"], expected)

    def test_infrastructure_paths_have_no_teaching_metadata(self):
        root = "D:/八年级物理/苏科版/"
        for folder in ("qb-upload-54ar0w_e/", "bank.db.sources/store/" + "a" * 64 + "/"):
            path = root + folder + "周测.docx"
            with self.subTest(path=path):
                self.assertIsNone(metadata.extract("周测", source_path=path)["subject"])
                self.assertEqual(enrich.infer_grade("周测", path, "9"), ("待补充", "unresolved"))
                self.assertEqual(enrich.infer_textbook("周测", path), ("待补充", "unresolved"))
                self.assertEqual(metadata.detect_subject("周测", "数学周测", path), "数学")
        self.assertEqual(metadata.detect_subject("周测", "", root + "周测.docx"), "物理")


class SubjectEnrichment(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "bank.db"
        self.conn = db.connect(self.path)
        self.addCleanup(self.conn.close)

    def add_source(self, name, stored):
        filename = f"{name}人教版第9章 浮力"
        question = _q("1", f"1．{name}材料提到了压强", section="一、简答题")
        fixture = _write_fixture(self.root, filename, [question], source_path=filename + ".docx")
        result = importer.import_file(self.conn, fixture)
        self.assertEqual(result["status"], "OK")
        sid = self.conn.execute("SELECT id FROM source_files WHERE file_name=?", (filename + ".docx",)).fetchone()[0]
        self.conn.execute("UPDATE source_files SET subject=? WHERE id=?", (stored, sid))
        self.conn.commit()
        return sid

    def knowledge(self, sid):
        return set(map(tuple, self.conn.execute(
            "SELECT l.name,ql.source FROM question_labels ql JOIN labels l ON l.id=ql.label_id"
            " JOIN questions q ON q.id=ql.question_id WHERE l.namespace='知识点' AND q.source_id=?", (sid,))))

    def test_grade_and_knowledge_require_source_evidence(self):
        fixtures = (("物理月考", "物理", True), ("旧卷", "物理", False),
                    ("周测", None, False), ("物理题集", "摄影", False),
                    ("物理化学联合卷", "物理", False), ("数学月考", "数学", False))
        subjects = [(self.add_source(name, stored), should_apply) for name, stored, should_apply in fixtures]
        # 当前数据库只有原始 schema；预演使用只读连接，比对整个文件含 schema。
        before = self.path.read_bytes()
        with closing(db.connect_readonly(self.path)) as readonly:
            dry = enrich.enrich(readonly, dry_run=True)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertNotIn("subject_source", [row[1] for row in self.conn.execute("PRAGMA table_info(source_files)")])
        applied = enrich.enrich(self.conn)
        self.assertEqual(dry["knowledge"], applied["knowledge"])
        self.assertEqual(dry["grade"], applied["grade"])
        for sid, should_apply in subjects:
            with self.subTest(sid=sid):
                grade = self.conn.execute("SELECT grade,grade_source FROM source_files WHERE id=?", (sid,)).fetchone()
                self.assertEqual(tuple(grade), ("八年级下册", "chapter_map") if should_apply else ("待补充", "unresolved"))
                expected = {("浮力", "chapter_title"), ("压强", "dictionary")} if should_apply else set()
                self.assertEqual(self.knowledge(sid), expected)
                structure = self.conn.execute("SELECT chapter,section FROM questions WHERE source_id=?", (sid,)).fetchone()
                self.assertEqual(tuple(structure), ("9", "一、简答题"))
        self.assertEqual(enrich.enrich(self.conn)["knowledge"]["new_links"], 0)

    def test_teacher_override_rechecks_unresolved_and_preserves_existing_links(self):
        sid = self.add_source("周测", "物理")
        enrich.enrich(self.conn)
        self.assertFalse(self.knowledge(sid))
        edit.update_file_metadata(self.conn, sid, {"subject": "物理"}, confirm=True)
        enrich.enrich(self.conn)
        existing = self.knowledge(sid)
        self.assertEqual(len(existing), 2)
        self.assertEqual(self.conn.execute("SELECT grade FROM source_files WHERE id=?", (sid,)).fetchone()[0], "八年级下册")
        # 另两份文件有直接的物理线索，但教师否定或清空了归属。
        for name, value in (("物理甲卷", "日语"), ("物理乙卷", "")):
            other = self.add_source(name, "物理")
            edit.update_file_metadata(self.conn, other, {"subject": value}, confirm=True)
            row = self.conn.execute("SELECT subject,subject_source FROM source_files WHERE id=?", (other,)).fetchone()
            self.assertEqual(tuple(row), (value or None, "manual"))
            enrich.enrich(self.conn)
            self.assertFalse(self.knowledge(other))
            self.assertEqual(self.conn.execute("SELECT grade FROM source_files WHERE id=?", (other,)).fetchone()[0], "待补充")
        edit.update_file_metadata(self.conn, sid, {"subject": ""}, confirm=True)
        self.assertEqual(enrich.enrich(self.conn)["knowledge"]["new_links"], 0)
        self.assertEqual(self.knowledge(sid), existing)


class SourceSubjectApi(ApiTestBase):
    def test_preview_assign_custom_and_clear(self):
        path = "/api/sources/1"
        before = list(self.conn.execute("SELECT * FROM question_versions"))
        impact = self.client.get(path + "/impact?field=subject").json()["data"]
        self.assertEqual(impact, {"field": "subject", "affected_questions": 3})
        def subject():
            return self.conn.execute("SELECT subject FROM source_files WHERE id=1").fetchone()[0]
        patch = {"subject": "  创意写作  "}
        self._assert_envelope(self.client.post(path + "/metadata", json=patch), code=40903, status=409)
        self.assertEqual(subject(), "物理")
        self.assertIsNone(self.conn.execute("SELECT subject_source FROM source_files WHERE id=1").fetchone()[0])
        self._assert_envelope(self.client.post(path + "/metadata", json={"textbook": "人教版", "confirm": True}))
        self.assertIsNone(self.conn.execute("SELECT subject_source FROM source_files WHERE id=1").fetchone()[0])
        self._assert_envelope(self.client.post(path + "/metadata", json={**patch, "confirm": True}))
        self.assertEqual(subject(), "创意写作")
        self._assert_envelope(self.client.post(path + "/metadata", json={"grade": "高一", "confirm": True}))
        self.assertEqual(subject(), "创意写作")
        self._assert_envelope(self.client.post(path + "/metadata", json={"subject": "", "confirm": True}))
        self.assertIsNone(subject())
        self.assertEqual(self.conn.execute("SELECT subject_source FROM source_files WHERE id=1").fetchone()[0], "manual")
        self.assertEqual(before, list(self.conn.execute("SELECT * FROM question_versions")))

    def test_invalid_and_missing_sources(self):
        for value in (123, ["物理"], "甲" * 81, "\ud800"):
            with self.subTest(value=repr(value)):
                response = self.client.post("/api/sources/1/metadata", content=json.dumps(
                    {"subject": value, "confirm": True}), headers={"Content-Type": "application/json"})
                self._assert_envelope(response, code=40000, status=400)
        self._assert_envelope(self.client.get("/api/sources/999/impact?field=subject"), code=40408, status=404)

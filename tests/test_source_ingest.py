"""从两个同名原卷覆盖切分、实际入库、文件失败和原样重试。"""
# ---------------------------------------------------------------------------
# title: 原卷来源接入回归
# description: 验证原路径分类、旧库来源接管、各代凭据、媒体指纹与原子失败恢复。
# author: 待补充
# version: 0.1.0
# category: 测试
# ---------------------------------------------------------------------------

from contextlib import closing, redirect_stderr, redirect_stdout
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4
from zipfile import ZipFile

from bank import blueprints, cli, db, edit, ingest
from pipeline import stage1


def make_docx(path, marker):
    path.parent.mkdir(parents=True, exist_ok=True)
    para = lambda t: f"<w:p><w:r><w:t>{t}</w:t></w:r></w:p>"
    body = (para("一、填空题") + para("1．" + marker + "第一题")
            + "<w:tbl><w:tr><w:tc>" + para("0.30") + "</w:tc></w:tr></w:tbl>"
            + para("2．" + marker + "第二题"))
    with ZipFile(path, "w") as archive:
        archive.writestr("word/document.xml",
                         '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                         f"<w:body>{body}</w:body></w:document>")
    return hashlib.sha256(path.read_bytes()).hexdigest()


class SourceIngestTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.inputs = self.root / "原卷"
        self.a, self.b = [self.inputs / k / "试卷.docx" for k in ("甲", "乙")]
        self.sha_a = make_docx(self.a, "蜗牛")
        self.sha_b = make_docx(self.b, "浮力")
        self.assertNotEqual(self.sha_a, self.sha_b)
        self.work = self.inputs / "工作目录"
        self.db = self.root / "私有.db"

    def run_ingest(self, *paths, code=0):
        before = set(self.work.glob("batches/*/result.json"))
        output = io.StringIO()
        with redirect_stdout(output), redirect_stderr(output):
            result = ingest.main([*map(str, paths), "--quiet", "--work-dir", str(self.work),
                                  "--db", str(self.db)])
        self.assertEqual(result, code, output.getvalue())
        if code == 2:
            return
        reports = set(self.work.glob("batches/*/result.json")) - before
        self.assertEqual(len(reports), 1)
        report = reports.pop()
        self.assertIn(str(report), output.getvalue())
        return json.loads(report.read_text(encoding="utf8"))["records"]

    def test_identity_and_replay_preserve_teacher_edits(self):
        records = self.run_ingest(self.inputs, self.a)
        by_sha = {r["sha256"]: r for r in records}
        self.assertEqual(set(by_sha), {self.sha_a, self.sha_b})
        self.assertEqual([(r["parsed_count"], r["new_count"], r["stored_count"]) for r in records],
                         [(3, 2, 2)] * 2)
        with closing(db.connect(self.db)) as conn:
            for sha, marker in ((self.sha_a, "蜗牛"), (self.sha_b, "浮力")):
                rows = conn.execute("SELECT q.text,s.path FROM questions q JOIN source_files s "
                                    "ON s.id=q.source_id WHERE s.sha256=? ORDER BY q.id", (sha,)).fetchall()
                self.assertTrue(all(marker in row["text"] for row in rows))
                self.assertEqual(len(rows), 2)
                self.assertEqual(Path(rows[0]["path"]), Path(by_sha[sha]["retained_path"]))
            edit.save_question(conn, 1, {"text": "1．教师改写原题"})
            conn.commit()
            before = list(conn.execute("SELECT id,version,text FROM questions ORDER BY id"))
            count = conn.execute("SELECT COUNT(*) FROM question_versions").fetchone()[0]
        repeated = self.run_ingest(self.inputs)
        self.assertEqual([r["status"] for r in repeated], ["existing"] * 2)
        with closing(db.connect_readonly(self.db)) as conn:
            self.assertEqual(before, list(conn.execute("SELECT id,version,text FROM questions ORDER BY id")))
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM question_versions").fetchone()[0], count)

    def test_failed_rerun_and_recovery(self):
        self.run_ingest(self.inputs)
        self.db = self.root / "另一库.db"
        original_b = self.b.read_bytes()
        self.b.write_bytes(b"bad zip")
        corrupt = hashlib.sha256(self.b.read_bytes()).hexdigest()
        self.assertNotEqual(corrupt, self.sha_b)
        records = self.run_ingest(self.a, self.b, code=1)
        self.assertEqual([r["status"] for r in records], ["imported", "failed"])
        self.assertIsNotNone(records[1]["error"])
        with closing(db.connect_readonly(self.db)) as conn:
            self.assertEqual([r[0] for r in conn.execute("SELECT sha256 FROM source_files")], [self.sha_a])
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM questions").fetchone()[0], 2)
        self.b.write_bytes(original_b)
        self.assertEqual(hashlib.sha256(self.b.read_bytes()).hexdigest(), self.sha_b)
        self.assertEqual([r["status"] for r in self.run_ingest(self.a, self.b)], ["existing", "imported"])

    def test_original_replaced_after_parsing(self):
        parse = stage1.process_file
        def replace_original(*args, **kwargs):
            parsed = parse(*args, **kwargs)
            self.a.write_bytes(b"original changed")
            self.assertNotEqual(hashlib.sha256(self.a.read_bytes()).hexdigest(), self.sha_a)
            return parsed
        with patch.object(stage1, "process_file", replace_original):
            record, = self.run_ingest(self.a)
        with closing(db.connect_readonly(self.db)) as conn:
            row = conn.execute("SELECT sha256,path FROM source_files").fetchone()
            self.assertEqual(row["sha256"], self.sha_a)
            self.assertEqual(record["sha256"], hashlib.sha256(Path(row["path"]).read_bytes()).hexdigest())

    def test_foreign_pair_rejected(self):
        parse = stage1.process_file
        def swap_piece(*args, **kwargs):
            parsed = parse(*args, **kwargs)
            file = Path(parsed["outputs"][0])
            before = json.loads(file.read_text(encoding="utf8"))
            self.assertEqual(before["source_sha256"], self.sha_a)
            file.write_text(json.dumps(dict(before, source_sha256=self.sha_b)), encoding="utf8")
            self.assertEqual(json.loads(file.read_text(encoding="utf8"))["source_sha256"], self.sha_b)
            return parsed
        with patch.object(stage1, "process_file", swap_piece):
            record, = self.run_ingest(self.a, code=1)
        self.assertIn("不一致", record["error"])
        with closing(db.connect_readonly(self.db)) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM source_files").fetchone()[0], 0)

    def test_changed_retained_file_rolls_back_the_source(self):
        import_file = ingest.importer.import_file
        def replace_cache(conn, pair, **kwargs):
            retained = Path(json.loads(pair.read_text(encoding="utf8"))["path"])
            retained.write_bytes(self.b.read_bytes())
            self.assertEqual(hashlib.sha256(retained.read_bytes()).hexdigest(), self.sha_b)
            return import_file(conn, pair, **kwargs)
        with patch.object(ingest.importer, "import_file", replace_cache):
            record, = self.run_ingest(self.a, code=1)
        self.assertIn("凭据", record["error"])
        with closing(db.connect_readonly(self.db)) as conn:
            for table in ("source_files", "questions", "question_versions", "question_fts"):
                self.assertEqual(conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0], 0)
        restored, = self.run_ingest(self.a)
        self.assertEqual((restored["status"], restored["sha256"]), ("imported", self.sha_a))

    def test_stage1_legacy_import_and_local_options(self):
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            for extra, expected in (([], 3), (["--filter-table-numeric"], 2), ([], 3)):
                command = [str(self.a), "--out", str(self.work), "--quiet", *extra]
                self.assertEqual(stage1.main(command), 0)
                summary = json.loads((self.work / "_summary.json").read_text(encoding="utf8"))
                self.assertEqual(summary["questions_total"], expected)
                direct = stage1.process_file(self.a, self.root / "直接调用", 10, False)
                self.assertEqual(direct["questions"]["questions"], 3)
            # 历史配对 JSON 只有 path，没有扫描时的来源指纹。
            for name in summary["records"][0]["outputs"]:
                file = Path(name)
                package = json.loads(file.read_text(encoding="utf8"))
                del package["source_sha256"]
                del package["original_path"]
                file.write_text(json.dumps(package), encoding="utf8")
                self.assertNotIn("source_sha256", json.loads(file.read_text(encoding="utf8")))
            self.assertEqual(cli.main(["import", summary["batch_dir"], "--db", str(self.db)]), 0)
            self.assertEqual(stage1.main([str(self.b), str(self.root / "缺失.docx"),
                                          "--out", str(self.work), "--quiet"]), 1)
            latest = json.loads((self.work / "_summary.json").read_text(encoding="utf8"))
            self.assertEqual((latest["files_ok"], latest["files_error"]), (1, 1))
            self.assertEqual(cli.main(["import", latest["batch_dir"], "--db", str(self.db)]), 0)
        with closing(db.connect_readonly(self.db)) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM questions").fetchone()[0], 4)

    def test_empty_lock_and_missing_inputs(self):
        empty = self.root / "空目录"
        empty.mkdir()
        (empty / "~$锁.docx").touch()
        self.run_ingest(empty, code=2)
        missing, = self.run_ingest(empty / "未找到.docx", code=1)
        self.assertIsNone(missing["source_id"])
        self.assertIsNone(missing["sha256"])

    def test_existing_source_path_recovery_and_empty_source(self):
        record, = self.run_ingest(self.a)
        with closing(db.connect(self.db)) as conn:
            changed = conn.execute("UPDATE source_files SET path='missing-original.docx' WHERE id=?",
                                   (record["source_id"],))
            self.assertEqual(changed.rowcount, 1)
            conn.commit()
        recovered, = self.run_ingest(self.a)
        self.assertEqual(recovered["status"], "existing")
        with closing(db.connect_readonly(self.db)) as conn:
            row = conn.execute("SELECT path FROM source_files WHERE id=?", (record["source_id"],)).fetchone()
            self.assertEqual(hashlib.sha256(Path(row[0]).read_bytes()).hexdigest(), self.sha_a)
        empty = self.root / "空白.docx"
        with ZipFile(empty, "w") as z:
            z.writestr("word/document.xml",
                       '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>')
        first, = self.run_ingest(empty)
        again, = self.run_ingest(empty)
        self.assertEqual((first["status"], first["stored_count"]), ("imported", 0))
        self.assertEqual((again["status"], again["stored_count"]), ("existing", 0))

    def parse_pair(self, source):
        with redirect_stdout(io.StringIO()):
            self.assertEqual(stage1.main([str(source), "--out", str(self.work), "--quiet"]), 0)
        summary = json.loads((self.work / "_summary.json").read_text(encoding="utf8"))
        return tuple(Path(name) for name in summary["records"][0]["outputs"])

    def legacy_import(self, path, target, *, code=0):
        with redirect_stdout(io.StringIO()):
            self.assertEqual(cli.main(["import", str(path), "--db", str(target)]), code)

    def test_origin_path_wins_in_both_commands_with_shared_bytes(self):
        self.work = self.root / "初中" / "物理" / "留存"
        fixtures = []
        for stage, subject in (("高中", "数学"), ("初中", "历史")):
            source = self.root / stage / subject / "周测.docx"
            source.parent.mkdir(parents=True)
            source.write_bytes(self.a.read_bytes())
            _, qjson = self.parse_pair(source)
            self.db = self.root / (subject + "-一步.db")
            record, = self.run_ingest(source)
            fixtures.append((source, qjson, record, stage, subject, self.db))
        self.assertEqual(fixtures[0][2]["retained_path"], fixtures[1][2]["retained_path"])
        for source, qjson, record, stage, subject, first in reversed(fixtures):
            source.unlink()
            self.assertFalse(source.exists())
            second = self.root / (subject + "-两步.db")
            self.legacy_import(qjson, second)
            for target in (first, second):
                with closing(db.connect_readonly(target)) as conn:
                    row = conn.execute("SELECT stage,subject,path,sha256 FROM source_files").fetchone()
                    self.assertEqual(tuple(row), (stage, subject, record["retained_path"], self.sha_a))

    def test_takeover_keeps_edits_and_allows_paper_after_original_moved(self):
        parsed = stage1.process_file(self.a, self.root / "旧文件", 10, False)
        self.legacy_import(parsed["outputs"][1], self.db)
        with closing(db.connect(self.db)) as conn:
            self.assertEqual(conn.execute("SELECT path FROM source_files").fetchone()[0], str(self.a))
            conn.execute("UPDATE source_files SET grade='人工分组',subject='人工学科'")
            edit.save_question(conn, 1, {"text": "1．教师校订后正文"})
            conn.commit()
            before = [list(conn.execute(f"SELECT * FROM {name} ORDER BY id"))
                      for name in ("questions", "question_versions", "images", "formulas", "paper_questions")]
        record, = self.run_ingest(self.a)
        self.assertEqual((record["status"],record["new_count"]), ("existing",0))
        self.a.rename(self.a.with_suffix(".bak"))
        self.assertFalse(self.a.exists())
        with closing(db.connect(self.db)) as conn:
            row = conn.execute("SELECT id,path,grade,subject FROM source_files").fetchone()
            self.assertEqual(tuple(row), (record["source_id"], record["retained_path"], "人工分组", "人工学科"))
            after = [list(conn.execute(f"SELECT * FROM {name} ORDER BY id"))
                     for name in ("questions", "question_versions", "images", "formulas", "paper_questions")]
            self.assertEqual(before, after)
            spec = dict(title="接管验证", seed="takeover", sections=[
                dict(qtype="填空题", count=2, score=1, require_answer=False)])
            plan = blueprints.preview(conn, spec)
            paper = blueprints.create(conn, dict(blueprint=spec, preview_digest=plan["preview_digest"],
                                                 request_id=str(uuid4())))
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM paper_questions WHERE paper_id=?",
                                          (paper["paper_id"],)).fetchone()[0], 2)

    def test_legacy_cli_rejects_damaged_pairs_and_keeps_healthy_batch_item(self):
        scan, questions = self.parse_pair(self.a)
        _, good = self.parse_pair(self.b)
        good_slot = questions.parent.parent / "healthy"
        good_slot.mkdir()
        for item in good.parent.glob("*.json"):
            (good_slot / item.name).write_bytes(item.read_bytes())
        original = [f.read_bytes() for f in (scan,questions)]
        cases = [(file, key) for file in (scan, questions) for key in ("path", "original_path", "source_sha256")]
        cases += [(file, "remove") for file in (scan, questions)]
        for index, (file, key) in enumerate(cases):
            with self.subTest(file=file.name, key=key):
                if key == "remove":
                    file.unlink()
                    self.assertFalse(file.exists())
                else:
                    data = json.loads(file.read_text(encoding="utf8"))
                    del data[key]
                    file.write_text(json.dumps(data), encoding="utf8")
                    self.assertNotIn(key, json.loads(file.read_text(encoding="utf8")))
                target = self.root / f"badpair-{index}.db"
                self.legacy_import(questions.parent.parent, target, code=1)
                with closing(db.connect_readonly(target)) as conn:
                    self.assertEqual([r[0] for r in conn.execute("SELECT sha256 FROM source_files")], [self.sha_b])
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM question_fts").fetchone()[0], 2)
                for part, contents in zip((scan,questions), original):
                    part.write_bytes(contents)

    def test_nonobject_orphan_does_not_stop_other_files(self):
        _, good = self.parse_pair(self.b)
        orphan = good.parent / "孤立.scan.json"
        for index, invalid in enumerate((None, [], 1)):
            with self.subTest(invalid=invalid):
                orphan.write_text(json.dumps(invalid), encoding="utf8")
                self.assertEqual(json.loads(orphan.read_text(encoding="utf8")), invalid)
                target = self.root / f"orphan-{index}.db"
                self.legacy_import(good.parent, target, code=1)
                with closing(db.connect_readonly(target)) as conn:
                    self.assertEqual(conn.execute("SELECT sha256 FROM source_files").fetchone()[0], self.sha_b)
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM question_fts").fetchone()[0], 2)

    def test_transitional_sha_and_unsigned_source_limits(self):
        pair = self.parse_pair(self.a)
        for file in pair:
            data = json.loads(file.read_text(encoding="utf8"))
            del data["original_path"]
            file.write_text(json.dumps(data), encoding="utf8")
            self.assertNotIn("original_path", json.loads(file.read_text(encoding="utf8")))
        self.legacy_import(pair[1], self.db)
        retained = Path(data["path"])
        retained.write_bytes(self.b.read_bytes())
        self.assertEqual(hashlib.sha256(retained.read_bytes()).hexdigest(), self.sha_b)
        self.legacy_import(pair[1], self.db, code=1)
        for file in pair:
            data = json.loads(file.read_text(encoding="utf8"))
            del data["source_sha256"]
            file.write_text(json.dumps(data), encoding="utf8")
        # 两套历史产物都缺 SHA 时，现存的有效 DOCX 无法回证当年解析的身份。
        self.legacy_import(pair[1], self.root / "无指纹.db")
        for contents in (None, b"<broken>", b"<not-word/>"):
            with self.subTest(contents=contents), ZipFile(retained, "w") as archive:
                if contents is not None:
                    archive.writestr("word/document.xml", contents)
            with ZipFile(retained) as verify:
                self.assertEqual("word/document.xml" in verify.namelist(), contents is not None)
            self.legacy_import(pair[1], self.db, code=1)
        retained.write_bytes(self.a.read_bytes())
        with ZipFile(retained, "a") as archive:
            archive.writestr("word/media/photo.png", b"photo-content-original")
        raw = retained.read_bytes()
        self.assertEqual(raw.count(b"photo-content-original"), 1)
        retained.write_bytes(raw.replace(b"photo-content-original", b"PHOTO-content-original"))
        with ZipFile(retained) as archive:
            self.assertEqual(archive.testzip(), "word/media/photo.png")
        self.legacy_import(pair[1], self.db, code=1)
        retained.unlink()
        self.assertFalse(retained.exists())
        self.legacy_import(pair[1], self.root / "只留JSON.db")

    def test_legacy_corrupt_source_cannot_be_adopted_by_matching_sha(self):
        self.a.write_bytes(b"damaged source")
        corrupt = hashlib.sha256(self.a.read_bytes()).hexdigest()
        self.assertNotEqual(corrupt, self.sha_a)
        with closing(db.connect(self.db)) as conn:
            conn.execute("INSERT INTO source_files(path,sha256,file_name) VALUES(?,?,?)",
                         (str(self.a), corrupt, self.a.name))
            conn.commit()
        record, = self.run_ingest(self.a, code=1)
        self.assertEqual(record["status"], "failed")
        with closing(db.connect_readonly(self.db)) as conn:
            self.assertEqual(conn.execute("SELECT path FROM source_files").fetchone()[0], str(self.a))

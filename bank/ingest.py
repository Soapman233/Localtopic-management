"""将本地 DOCX 原卷按来源接入指定题库，保留本批结果与持久原卷。"""
# ---------------------------------------------------------------------------
# title: 原卷一步入库
# description: 为 CLI 和网页作业接入原卷，核对来源指纹、留存原件，重试时保留教师修订。
# author: 待补充
# version: 0.1.0
# category: 阶段2-题库
# ---------------------------------------------------------------------------

from __future__ import annotations

import argparse
import sqlite3
import sys
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from uuid import uuid4

from pipeline import source_batch as batch, stage1
from . import db, enrich, importer


@dataclass
class IngestOptions:
    timeout: float = 10
    filter_table_numeric: bool = False
    quiet: bool = True
    limit: int = 0


class SourceFormatError(ValueError):
    """原卷不能作为有效 DOCX 解析。"""


def _open_database(path: Path):
    official = Path(__file__).resolve().parents[1] / "outputs" / "bank.db"
    if official.exists() and path.exists() and official.samefile(path):
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        backup = official.with_name(f"bank.backup-{stamp}-{uuid4().hex[:8]}.db")
        with closing(db.connect_readonly(official)) as source, closing(sqlite3.connect(backup)) as copy:
            source.backup(copy)
        check = enrich.verify_backup(official, backup)
        if not check["ok"] or not check["rowcounts_equal"]:
            raise ValueError(f"交付库备份校验失败：{check['verdict']}，请核对 {backup}")
        print(f"已验证交付库备份 {backup}")
    return db.connect(path)


def _parse(source, pair_dir, args, record):
    parsed = stage1.process_file(source.path, pair_dir, args.timeout, not args.quiet,
                                 filter_table_numeric=args.filter_table_numeric,
                                 original_path=source.original_path)
    if parsed["status"] != "OK":
        if parsed.get("io_error"):
            raise OSError(parsed["error"])
        raise SourceFormatError(parsed["error"])
    paths = [pair_dir / f"{source.path.stem}.{suffix}.json" for suffix in ("scan", "questions")]
    if parsed["outputs"] != [str(path) for path in paths]:
        raise ValueError("预处理产物路径与本次记录不一致")
    record["parsed_count"] = parsed["questions"]["questions"]
    return paths[1]


def _ingest_file(conn, run, path, index, args, record):
    retained, sha = run.retain(path)
    record.update(retained_path=str(retained), sha256=sha)
    source = importer.SourceReceipt(path, retained, sha)
    lookup = "SELECT id, path FROM source_files WHERE sha256=?"
    existing = conn.execute(lookup, (sha,)).fetchone()
    pair = None
    if existing is None:
        pair = _parse(source, run.pairs / str(index), args, record)

    # 解析期间允许其他写入。取得 SQLite 写锁后重新判定来源，避免覆盖教师修订。
    conn.execute("BEGIN IMMEDIATE")
    existing = conn.execute(lookup, (sha,)).fetchone()
    if existing:
        source_id = existing["id"]
        importer.read_docx_source(retained, sha)
        if existing["path"] != str(retained):
            conn.execute("UPDATE source_files SET path=? WHERE id=?", (str(retained), source_id))
        status, added = "existing", 0
        count = conn.execute("SELECT COUNT(*) FROM questions WHERE source_id=?", (source_id,)).fetchone()[0]
        conn.commit()
    elif pair is not None:
        result = importer.import_file(conn, pair, expected_source=source)
        if result["status"] != "OK":
            raise ValueError(result["error"])
        source_id = result["source_id"]
        status, added = "imported", result["new"]
        count = result["stored_count"]
    else:
        raise ValueError("本次处理期间已有来源被移除，请重试原命令")
    record.update(status=status, source_id=source_id, stored_count=count, new_count=added)


def _new_record(path):
    return dict(original_path=str(path), retained_path=None, sha256=None, status="failed",
                parsed_count=None, new_count=0, stored_count=None, source_id=None, error=None)


def _write_report(run, database, args, records):
    report = run.root / "result.json"
    batch.write_json(report, dict(batch_id=run.root.name, db_path=str(database),
                                  options=dict(filter_table_numeric=args.filter_table_numeric,
                                               limit=args.limit, timeout=args.timeout), records=records))
    return report


def ingest_one(path: Path, database: Path, work: Path) -> dict:
    """以单个批次接入网页已确认的原卷，沿用 CLI 的备份、留存和单文件事务。"""
    run = batch.SourceBatch(work)
    args = IngestOptions()
    record = _new_record(path)
    try:
        with closing(_open_database(database)) as conn, conn:
            _ingest_file(conn, run, path, 1, args, record)
    except Exception as exc:
        record["error"] = str(exc)
        raise
    finally:
        _write_report(run, database, args, [record])
    return {key: record[key] for key in ("status", "source_id", "parsed_count", "new_count", "stored_count")}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    batch.add_options(parser)
    parser.add_argument("--db", type=Path, required=True, help="目标 SQLite 题库")
    parser.add_argument("--work-dir", type=Path, required=True, help="随题库长期保存的来源目录")
    args = batch.parse_options(parser, argv)
    work, database = args.work_dir.resolve(), args.db.resolve()
    paths = batch.targets(args.inputs, work, args.limit)
    if not paths:
        print("没有可处理的 DOCX 原卷", file=sys.stderr)
        return 2
    try:
        run = batch.SourceBatch(work)
    except OSError as exc:
        print(f"无法创建来源批次 {work}：{exc}", file=sys.stderr)
        return 1
    records = []
    conn = None
    try:
        try:
            conn = _open_database(database)
            database_error = None
        except (OSError, ValueError, sqlite3.Error) as exc:
            database_error = str(exc)
        for index, path in enumerate(paths, 1):
            record = _new_record(path)
            try:
                if database_error is not None:
                    raise ValueError(f"无法打开目标题库：{database_error}")
                _ingest_file(conn, run, path, index, args, record)
            except (ValueError, OSError, sqlite3.Error) as exc:
                if conn is not None:
                    conn.rollback()
                record["error"] = str(exc)
                print(f"{path}  失败：{exc}。修正来源或目标路径后重跑本命令。", file=sys.stderr)
            else:
                label = "已入库" if record["status"] == "imported" else "原已入库"
                parsed = record["parsed_count"] if record["parsed_count"] is not None else "已跳过"
                print(f"{path}  {label}  解析条目 {parsed}，新增 {record['new_count']} 题，"
                      f"来源 #{record['source_id']} 库内共 {record['stored_count']} 题")
            records.append(record)
    finally:
        if conn is not None:
            conn.close()
    report = _write_report(run, database, args, records)
    print(f"批次结果 {report}\n请随题库保留来源目录 {work}")
    return int(any(r["status"] == "failed" for r in records))


if __name__ == "__main__":
    raise SystemExit(main())

"""Stage 1 - offline preprocessing pipeline.

Takes real DOCX papers and produces, per file:
  * a normalised structure (paragraphs with ⟦Fn⟧ placeholders, formulas as LaTeX, images)
  * a question segmentation (each question with its formulas and images attached)
  * a review queue (equations that could not be converted automatically)

Everything downstream (question bank, paper assembly, export) consumes this output, so
no later stage ever has to parse a DOCX again.

Usage:
    python -m pipeline.stage1 <file-or-dir> [...]
    python -m pipeline.stage1 <file> --out outputs/preprocess
    python -m pipeline.stage1 <dir> --limit 5 --timeout 8
"""
# ---------------------------------------------------------------------------
# title: 阶段1 主管线
# description: 按批次解析原卷并写入配对凭据，保留输入路径、留存路径、摘要及解析失败原因。
# author: 待补充
# version: 0.1.0
# category: 阶段1-预处理
# ---------------------------------------------------------------------------

from __future__ import annotations

import argparse
import sys
import time
import traceback
from pathlib import Path

from . import docx_scan, segment
from . import source_batch as batch

DEFAULT_OUT = Path("outputs/preprocess")


def process_file(path: Path, out_dir: Path, timeout: float, verbose: bool, *,
                 filter_table_numeric: bool = False, original_path: Path | None = None):
    started = time.perf_counter()
    record = {"file": str(path), "name": path.name}
    try:
        path = path.resolve()
        sha = batch.file_hash(path)
        doc = docx_scan.scan(path, timeout=timeout)
        seg = segment.segment(doc, filter_table_numeric=filter_table_numeric)

        out_dir.mkdir(parents=True, exist_ok=True)
        stem = path.stem
        if batch.file_hash(path) != sha:
            raise ValueError("解析期间原卷已改变，请重新处理")
        receipt = dict(original_path=str((original_path or path).absolute()), source_sha256=sha)
        scan_path = out_dir / f"{stem}.scan.json"
        seg_path = out_dir / f"{stem}.questions.json"
        batch.write_json(scan_path, dict(docx_scan.to_dict(doc), **receipt))
        batch.write_json(seg_path, dict(segment.to_dict(seg, doc), **receipt))

        review = [
            {"id": f.id, "kind": f.kind, "status": f.status, "progid": f.progid,
             "part": f.part, "paragraph": f.paragraph, "preview": f.preview}
            for f in doc.formulas.values() if f.needs_review
        ]
        record.update({
            "status": "OK",
            "scan": doc.stats,
            "questions": seg.stats,
            "review_count": len(review),
            "review": review[:50],
            "outputs": [str(scan_path), str(seg_path)],
            "seconds": round(time.perf_counter() - started, 2),
        })
        if verbose:
            print(f"  {path.name[:60]:60s} q={seg.stats['questions']:3d} "
                  f"f={doc.stats['formulas']:4d} review={len(review):3d} "
                  f"{record['seconds']:5.1f}s", flush=True)
    except Exception as e:
        record.update({"status": "ERROR", "error": str(e),
                       "io_error": isinstance(e, OSError),
                       "traceback": traceback.format_exc()[-800:],
                       "seconds": round(time.perf_counter() - started, 2)})
        if verbose:
            print(f"  {path.name[:60]:60s} ERROR {e}", flush=True)
    return record


def main(argv=None):
    ap = argparse.ArgumentParser(prog="pipeline.stage1",
                                 description="Stage 1 preprocessing: DOCX -> structured questions + LaTeX")
    batch.add_options(ap)
    ap.add_argument("--out", default=str(DEFAULT_OUT), help="output directory")
    args = batch.parse_options(ap, argv)
    out_dir = Path(args.out).resolve()
    targets = batch.targets(args.inputs, out_dir, args.limit)
    if not targets:
        print("没有可处理的 DOCX 原卷", file=sys.stderr)
        return 2

    try:
        run = batch.SourceBatch(out_dir)
    except OSError as exc:
        print(f"无法创建预处理批次 {out_dir}：{exc}", file=sys.stderr)
        return 1
    records = []
    t0 = time.perf_counter()
    for i, path in enumerate(targets, 1):
        if not args.quiet:
            print(f"[{i}/{len(targets)}] {path.name[:70]}", flush=True)
        record = {"file": str(path), "name": path.name, "original_path": str(path),
                  "retained_path": None, "sha256": None}
        try:
            retained, sha = run.retain(path)
            record.update(retained_path=str(retained), sha256=sha)
            parsed = process_file(retained, run.pairs / str(i), args.timeout, not args.quiet,
                                  filter_table_numeric=args.filter_table_numeric, original_path=path)
            record.update(parsed, file=str(path))
        except (OSError, ValueError) as exc:
            record.update(status="ERROR", error=str(exc))
        if record["status"] != "OK":
            print(f"失败 {path}  {record['error']}。修正原卷后重跑本命令。", file=sys.stderr)
        records.append(record)

    ok = [r for r in records if r["status"] == "OK"]
    summary = {
        "batch_id": run.root.name, "batch_dir": str(run.pairs),
        "options": {"filter_table_numeric": args.filter_table_numeric, "timeout": args.timeout,
                    "limit": args.limit},
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "files_total": len(records),
        "files_ok": len(ok),
        "files_error": len(records) - len(ok),
        "questions_total": sum(r.get("questions", {}).get("questions", 0) for r in ok),
        "formulas_total": sum(r.get("scan", {}).get("formulas", 0) for r in ok),
        "formulas_ok": sum(r.get("scan", {}).get("ok", 0) for r in ok),
        "formulas_need_review": sum(r.get("review_count", 0) for r in ok),
        "images_referenced": sum(r.get("scan", {}).get("images_referenced", 0) for r in ok),
        "seconds": round(time.perf_counter() - t0, 2),
        "records": records,
    }
    batch.write_json(run.root / "_summary.json", summary)
    batch.write_json(out_dir / "_summary.json", summary)

    f_total = summary["formulas_total"]
    rate = round(summary["formulas_ok"] / f_total, 4) if f_total else None
    print("\n--- Stage 1 summary ---")
    print(f"files          : {summary['files_ok']}/{summary['files_total']} ok")
    print(f"questions      : {summary['questions_total']}")
    print(f"formulas       : {summary['formulas_ok']}/{f_total} converted  (rate {rate})")
    print(f"need review    : {summary['formulas_need_review']}")
    print(f"images linked  : {summary['images_referenced']}")
    print(f"elapsed        : {summary['seconds']}s")
    print(f"本批凭据       : {run.root / '_summary.json'}")
    print(f"本批可导入目录 : {run.pairs}")
    return 1 if summary["files_error"] else 0


if __name__ == "__main__":
    raise SystemExit(main())

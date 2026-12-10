"""管理单批输入、持久原卷和成功发布的预处理产物。"""
# ---------------------------------------------------------------------------
# title: 原卷批次与来源留存
# description: 枚举独立输入、按内容留存原卷并原子发布批次凭据。
# author: 待补充
# version: 0.1.0
# category: 阶段1-预处理
# ---------------------------------------------------------------------------

from __future__ import annotations

import hashlib
import json
import math
import os
import tempfile
from pathlib import Path
from uuid import uuid4

_MARKER = ".source-batch-managed"


def add_options(parser):
    parser.add_argument("inputs", nargs="+", help="DOCX 原卷或目录")
    parser.add_argument("--limit", type=int, default=0, help="每个输入目录最多处理的原卷数，0 表示全部")
    parser.add_argument("--timeout", type=float, default=10, help="单块公式解析超时秒数")
    parser.add_argument("--filter-table-numeric", action="store_true", help="切分时过滤表格纯数值行")
    parser.add_argument("--quiet", action="store_true", help="仅打印结果及报告位置")


def parse_options(parser, argv):
    args = parser.parse_args(argv)
    if args.limit < 0 or args.timeout <= 0 or not math.isfinite(args.timeout):
        parser.error("limit 须为非负整数，timeout 须为正的有限秒数")
    return args


def targets(inputs, work: Path, limit: int) -> list[Path]:
    paths = []
    for raw in inputs:
        path = Path(raw).resolve()
        if path.is_dir():
            found = []
            for directory, children, files in os.walk(path):
                root = Path(directory)
                if _MARKER in files or (root == work and root != path):
                    children.clear()
                    continue
                found.extend(root / name for name in files
                             if name.lower().endswith(".docx") and not name.startswith("~$"))
            paths.extend(sorted(found)[:limit or None])
        elif not path.name.startswith("~$"):
            paths.append(path)
    return list(dict.fromkeys(paths))


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, name = tempfile.mkstemp(dir=path.parent)
    pending = Path(name)
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as temp:
            json.dump(data, temp, ensure_ascii=False, indent=2)
        pending.replace(path)
    finally:
        pending.unlink(missing_ok=True)


def file_hash(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


class SourceBatch:
    def __init__(self, work: Path):
        self.store = work / "store"
        self.root = work / "batches" / uuid4().hex
        for folder in (self.store, self.root.parent):
            folder.mkdir(parents=True, exist_ok=True)
            (folder / _MARKER).touch(exist_ok=True)
        self.pairs = self.root / "pairs"
        self.pairs.mkdir(parents=True)

    def retain(self, original: Path) -> tuple[Path, str]:
        """读取一次原卷，同时计算本次留存字节的摘要。"""
        if original.suffix.lower() != ".docx":
            raise ValueError("需要 DOCX 格式原卷")
        digest = hashlib.sha256()
        handle, name = tempfile.mkstemp(dir=self.store)
        pending = Path(name)
        try:
            with os.fdopen(handle, "wb") as out, original.open("rb") as source:
                for chunk in iter(lambda: source.read(1 << 20), b""):
                    digest.update(chunk)
                    out.write(chunk)
            sha = digest.hexdigest()
            retained = self.store / sha / original.name
            if not retained.is_file() or file_hash(retained) != sha:
                retained.parent.mkdir(parents=True, exist_ok=True)
                pending.replace(retained)
            return retained, sha
        finally:
            pending.unlink(missing_ok=True)

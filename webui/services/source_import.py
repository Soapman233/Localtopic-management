"""本机单份原卷上传的入口边界及后台作业。"""
# ---------------------------------------------------------------------------
# title: 网页原卷导入服务
# description: 校验本机同源、目标题库及原卷大小，暂存 DOCX 并提交单份接入作业。
# author: 待补充
# version: 0.1.0
# category: Web界面
# ---------------------------------------------------------------------------

from __future__ import annotations

import ipaddress
import ntpath
from pathlib import Path, PureWindowsPath
import re
import shutil
import sqlite3
import tempfile
from urllib.parse import urlsplit
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile
import zlib

from fastapi import Request
from python_multipart.exceptions import MultipartParseError
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from bank import ingest
from .. import config, db, jobs
from ..errors import ApiError, ConfirmationRequired, ConflictError, ForbiddenError, ValidationError


FILE_LIMIT = 32 << 20
FORM_OVERHEAD = 64 << 10
EXPANDED_LIMIT = 128 << 20


class InvalidUpload(ValidationError):
    code = 40011


class TargetChanged(ConflictError):
    code = 40910


def _target(expected: str) -> Path:
    actual = config.get_db_path()
    if str(actual) != expected:
        raise TargetChanged("当前题库已切换，请核对新的题库后重新确认导入。")
    return actual.resolve()


def _origin(value: str):
    """只接受完整 HTTP(S) 回环 origin，并以有效端口比较同源。"""
    if not re.fullmatch(r"https?://(?:[A-Za-z0-9.]+|\[[0-9A-Fa-f:]+\])(?::[0-9]+)?", value):
        raise ValueError
    url = urlsplit(value)
    if url.hostname != "localhost" and not ipaddress.ip_address(url.hostname).is_loopback:
        raise ValueError
    return url.scheme, url.hostname, url.port if url.port is not None else (443 if url.scheme == "https" else 80)


def _require_local(request: Request):
    try:
        host, = request.headers.getlist("host")
        origin, = request.headers.getlist("origin")
        if (request.app.state.edition == "local" and request.client
                and ipaddress.ip_address(request.client.host).is_loopback
                and _origin(origin) == _origin(f"{request.scope['scheme']}://{host}")):
            return
    except ValueError:
        pass
    raise ForbiddenError("请从本机题库页面导入；线上题库请联系管理员。")


class _FormParser(MultiPartParser):
    """限制实际接收量，并拒绝文件名兼容转换和缺少结束边界的表单。"""
    complete = False

    def on_headers_finished(self):
        # 上游为兼容旧浏览器会自行截短 Windows 路径。这里先检查原始参数。
        if b"\\" in self._current_part.content_disposition:
            raise MultiPartException("文件名不能含路径")
        super().on_headers_finished()

    def on_header_value(self, data, start, end):
        if len(self._current_partial_header_value) + end - start > 8192:
            raise MultiPartException("表单头过长")
        super().on_header_value(data, start, end)

    def on_header_field(self, data, start, end):
        if len(self._current_partial_header_name) + end - start > 128:
            raise MultiPartException("表单头过长")
        super().on_header_field(data, start, end)

    def on_end(self):
        self.complete = True

    async def read_form(self):
        try:
            form = await self.parse()
            if not self.complete:
                raise MultiPartException("上传未完成")
            return form
        except BaseException:
            for spool in self._files_to_close_on_error:
                spool.close()
            raise


async def _read_form(request: Request):
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "multipart/form-data":
        raise InvalidUpload("请选择一个 DOCX 原卷重新上传。")

    async def bounded_stream():
        received = 0
        async for chunk in request.stream():
            received += len(chunk)
            if received > FILE_LIMIT + FORM_OVERHEAD:
                raise InvalidUpload("单份原卷最大为 32 MiB。", http_status=413)
            yield chunk

    parser = _FormParser(request.headers, bounded_stream(), max_files=1, max_fields=2, max_part_size=8192)
    try:
        return await parser.read_form()
    except (MultiPartException, MultipartParseError, ValueError) as exc:
        raise InvalidUpload("上传表单不完整或含多余文件，请重新选择一份 DOCX 原卷。") from exc


def _filename(upload) -> str:
    if not isinstance(upload, UploadFile) or not upload.filename:
        raise InvalidUpload("请选择一份 DOCX 原卷。")
    name = upload.filename
    if (not name.lower().endswith(".docx") or not name[:-5].strip(" .")
            or len(name.encode("utf-8")) > 240 or name.startswith("~$")
            or re.search(r'[<>:"/\\|?*\x00-\x1f\x7f-\x9f]', name)
            or (ntpath.isreserved(name) if hasattr(ntpath, "isreserved") else PureWindowsPath(name).is_reserved())):
        raise InvalidUpload("请使用有效的 DOCX 原卷文件名，关闭 Word 后选择原卷。")
    if not upload.size:
        raise InvalidUpload("原卷为空，请重新选择。")
    if upload.size > FILE_LIMIT:
        raise InvalidUpload("单份原卷最大为 32 MiB。", http_status=413)
    return name


def _stage(upload: UploadFile, path: Path):
    with path.open("xb") as target:
        shutil.copyfileobj(upload.file, target, length=1 << 20)
    try:
        with ZipFile(path) as package:
            entries = package.infolist()
            if (len(entries) > 5000 or sum(item.file_size for item in entries) > EXPANDED_LIMIT
                    or any(item.flag_bits & 1 for item in entries)):
                raise InvalidUpload("原卷内容过大或已加密，请另存为普通 DOCX 后重试。")
            document = package.getinfo("word/document.xml")
            if not document.file_size or document.file_size > 16 << 20 or package.testzip():
                raise InvalidUpload("原卷正文过大、为空或文件已损坏，请另存为 DOCX 后重试。")
    except (BadZipFile, KeyError, RuntimeError, EOFError, zlib.error) as exc:
        raise InvalidUpload("无法读取原卷，请用 Word 或 WPS 另存为 DOCX 后重试。") from exc


def _run(staging, name: str, expected: str, database: Path):
    with staging, db.WRITE_LOCK:
        if _target(expected) != database:
            raise TargetChanged("当前题库已切换，请核对新的题库后重新确认导入。")
        path = Path(staging.name) / name
        try:
            # 管线按 WordprocessingML 读取正文，其他 XML 根节点不能当成“成功、零题”。
            with ZipFile(path) as archive, archive.open("word/document.xml") as document:
                _, root = next(ElementTree.iterparse(document, events=("start",)))
                if root.tag != "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}document":
                    raise ingest.SourceFormatError("正文格式不受支持")
            result = ingest.ingest_one(path, database, database.with_name(database.name + ".sources"))
        except (ingest.SourceFormatError, ElementTree.ParseError, StopIteration) as exc:
            raise InvalidUpload("原卷内容无法解析，请另存为 DOCX 后重试。") from exc
        except (OSError, sqlite3.Error, ValueError) as exc:
            raise ApiError("原卷入库失败，请检查题库、来源目录和备份的可写空间，修正后重试。") from exc
        return dict(result, file_name=name)


async def submit(request: Request):
    _require_local(request)
    form = await _read_form(request)
    try:
        keys = [key for key, _ in form.multi_items()]
        if len(keys) != len(set(keys)) or set(keys) - {"file", "confirm", "expected_db"}:
            raise InvalidUpload("请一次提交一份原卷，并核对确认字段。")
        if form.get("confirm") != "true":
            raise ConfirmationRequired("请核对原卷和目标题库，再确认导入。")
        expected = form.get("expected_db")
        if not isinstance(expected, str) or not expected:
            raise InvalidUpload("缺少目标题库，请刷新页面后重新确认。")
        database = _target(expected)
        upload = form.get("file")
        name = _filename(upload)
        staging = tempfile.TemporaryDirectory(prefix="qb-upload-")
        try:
            await run_in_threadpool(_stage, upload, Path(staging.name) / name)
            return jobs.get_manager().submit("source_import", _run, staging=staging, name=name,
                                             expected=expected, database=database)
        except BaseException:
            staging.cleanup()
            raise
    finally:
        await form.close()

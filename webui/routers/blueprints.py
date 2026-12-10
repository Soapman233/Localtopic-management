"""命题蓝图的题型统计、试配与确认接口。"""
# ---------------------------------------------------------------------------
# title: webui 命题蓝图路由
# description: 读取全库或分科题型，接收预览与确认成卷请求并返回统一响应。
# author: 待补充
# version: 0.1.0
# category: Web界面-后端
# ---------------------------------------------------------------------------

import json
from decimal import Decimal, InvalidOperation

from fastapi import APIRouter, Depends, Request

from bank import blueprints, export_content
from .. import db, errors

router = APIRouter(prefix="/api/blueprints", tags=["blueprints"])


def _object_schema(properties):
    return dict(type="object", additionalProperties=False, required=list(properties), properties=properties)


_BLUEPRINT_SCHEMA = _object_schema({
    "title": {"type": "string", "description": "试卷标题，去除首尾空白后为 1 至 200 字"},
    "seed": {"type": "string", "pattern": "^[a-zA-Z0-9_-]{1,64}$"},
    "sections": {"type": "array", "minItems": 1, "maxItems": 20, "items": _object_schema({
        "qtype": {"type": "string", "description": "每种题型只设一行，去除首尾空白后为 1 至 80 字"},
        "count": {"type": "integer", "minimum": 1, "maximum": 100},
        "score": {"type": "number", "exclusiveMinimum": 0, "maximum": 100, "multipleOf": 0.01},
        "require_answer": {"type": "boolean"},
    })},
})
_BLUEPRINT_SCHEMA["properties"]["subject"] = {"type": "string", "description": "可选学科，去除首尾空白后为 1 至 80 字"}


def _request_schema(schema):
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema}}}}


async def _json_body(request: Request):
    # 保留分值原始精度；先转 float 会把部分超精度分值四舍五入成合法输入。
    try:
        return json.loads(await request.body(), parse_float=Decimal)
    except (ValueError, InvalidOperation) as exc:
        raise errors.bad_request(40010, "请求体须为有效 JSON。") from exc


def _respond(operation, conn, body):
    try:
        return errors.ok(operation(conn, body))
    except blueprints.BlueprintError as exc:
        error = errors.bad_request if exc.code == 40010 else errors.conflict
        raise error(exc.code, str(exc), exc.data) from exc
    except export_content.ExportContentError as exc:
        raise errors.to_api_error(exc) from exc


@router.get("/options")
def options(subject: str | None = None):
    with db.read_conn() as conn:
        return _respond(blueprints.options, conn, subject)


@router.post("/preview", openapi_extra=_request_schema(_BLUEPRINT_SCHEMA))
def preview(body=Depends(_json_body)):
    with db.read_conn() as conn:
        return _respond(blueprints.preview, conn, body)


@router.post("/create", openapi_extra=_request_schema(_object_schema({
    "blueprint": _BLUEPRINT_SCHEMA,
    "request_id": {"type": "string", "format": "uuid"},
    "preview_digest": {"type": "string", "pattern": "^[a-f0-9]{64}$"},
})))
def create(body=Depends(_json_body)):
    with db.write_txn() as conn:
        return _respond(blueprints.create, conn, body)

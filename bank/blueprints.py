"""命题蓝图的只读试配、确认及幂等成卷。"""
# ---------------------------------------------------------------------------
# title: 命题蓝图
# description: 在选定学科的真实题型与答案条件内试配，按预览摘要和请求标识原子成卷。
# author: 待补充
# version: 0.1.0
# category: 阶段3-组卷
# ---------------------------------------------------------------------------

from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from decimal import Decimal
from uuid import UUID

from . import answers, export_content, paper
from .textutil import PLACEHOLDER_RE


class BlueprintError(ValueError):
    """蓝图输入或确认依据有误，包含供界面恢复操作的数据。"""

    def __init__(self, code, message, data=None):
        super().__init__(message)
        self.code = code
        self.data = data


def _fields(value, required, label):
    if not isinstance(value, dict) or set(value) != set(required):
        raise BlueprintError(40010, f"{label}须包含且仅包含 {', '.join(required)}。")


def _text(value, label, limit):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= limit:
        raise BlueprintError(40010, f"{label}须为 1 至 {limit} 个字符。")
    if re.search(r"[\ud800-\udfff]", value):
        raise BlueprintError(40010, f"{label}含不完整的 Unicode 字符。")
    return value.strip()


def _score(value, label):
    if type(value) not in (int, float, Decimal):
        raise BlueprintError(40010, f"{label}须为数值。")
    number = Decimal(str(value))
    if not number.is_finite() or not 0 < number <= 100 or number != number.quantize(Decimal(".01")):
        raise BlueprintError(40010, f"{label}须大于 0、不超过 100，且最多两位小数。")
    return float(number)


def _normalize(blueprint):
    fields = ("title", "seed", "sections")
    has_subject = isinstance(blueprint, dict) and "subject" in blueprint
    _fields(blueprint, (*fields, "subject") if has_subject else fields, "蓝图")
    title = _text(blueprint["title"], "试卷标题", 200)
    seed = blueprint["seed"]
    if not isinstance(seed, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", seed):
        raise BlueprintError(40010, "seed 须为 1 至 64 个英文字母、数字、连字符或下划线。")
    rows = blueprint["sections"]
    if not isinstance(rows, list) or not 1 <= len(rows) <= 20:
        raise BlueprintError(40010, "请设置 1 至 20 个大题。")
    sections, seen = [], set()
    for index, row in enumerate(rows, 1):
        label = f"第 {index} 行"
        _fields(row, ("qtype", "count", "score", "require_answer"), label)
        qtype = _text(row["qtype"], f"{label}题型", 80)
        if qtype in seen:
            raise BlueprintError(40010, f"{label}的题型重复，每种题型只能设置一次。")
        seen.add(qtype)
        count = row["count"]
        if type(count) is not int or not 1 <= count <= 100:
            raise BlueprintError(40010, f"{label}题数须为 1 至 100 的整数。")
        if type(row["require_answer"]) is not bool:
            raise BlueprintError(40010, f"{label}的 require_answer 须为布尔值。")
        sections.append(dict(qtype=qtype, count=count, score=_score(row["score"], f"{label}分值"),
                             require_answer=row["require_answer"]))
    if sum(row["count"] for row in sections) > 100:
        raise BlueprintError(40010, "每份蓝图最多可选 100 道题。")
    normalized = dict(title=title, seed=seed, sections=sections)
    if has_subject:
        normalized["subject"] = _text(blueprint["subject"], "学科", 80)
    return normalized


def _qtype(value):
    return (value or "").strip() or "未分类"


def _question_scope(subject):
    if subject is None:
        return " FROM questions q", ()
    return " FROM questions q JOIN source_files s ON s.id=q.source_id WHERE s.subject=?", (subject,)


def options(conn, subject=None):
    """按去除 Unicode 首尾空白后的真实题型统计。"""
    counts = Counter()
    scope, params = _question_scope(_text(subject, "学科", 80) if subject is not None else None)
    for kind, count in conn.execute("SELECT q.qtype, COUNT(*)" + scope + " GROUP BY q.qtype", params):
        counts[_qtype(kind)] += count
    return {"qtypes": [{"qtype": kind, "count": counts[kind]} for kind in sorted(counts)]}


def _excerpt(snapshot):
    """只向预览提供可见题干中引用的公式，截断不拆开占位符。"""
    stem, _, _ = answers.split_inline(snapshot["text"] or "")
    if stem.startswith(answers.ANS_MARKERS + answers.ANA_MARKERS):
        return {"excerpt": ""}
    text = " ".join(stem.split())
    end = 160
    references = {}
    for match in PLACEHOLDER_RE.finditer(text):
        if match.start() >= end:
            break
        if match.end() > end:
            end = match.start()
            break
        references[match.group(1)] = None
    result = {"excerpt": text[:end]}
    formulas = {f["fid"]: f["latex"] for f in snapshot["formulas"]}
    visible = [{"fid": fid, "latex": formulas[fid]} for fid in references if fid in formulas]
    if visible:
        result["excerpt_formulas"] = visible
    return result


def _preview(conn, blueprint):
    """调用方已持有跨查询一致的数据库视图。"""
    requirements = {row["qtype"]: row for row in blueprint["sections"]}
    candidates = {kind: [] for kind in requirements}
    scope, params = _question_scope(blueprint.get("subject"))
    for qid, kind, answer in conn.execute("SELECT q.id, q.qtype, q.answer" + scope, params):
        kind = _qtype(kind)
        if kind in requirements and (not requirements[kind]["require_answer"] or (answer or "").strip()):
            candidates[kind].append(qid)

    seed = blueprint["seed"]
    def rank(qid):
        return hashlib.sha256(f"{seed}:{qid}".encode("ascii")).digest(), qid

    evidence, sections = [], []
    for row in blueprint["sections"]:
        pool = candidates[row["qtype"]]
        ids = sorted(pool, key=rank)[:row["count"]]
        items, hashes = [], []
        for qid in ids:
            snap = paper._snapshot_question(conn, qid, readonly=True)
            hashes.append(export_content.digest(snap))
            items.append(dict(question_id=qid, version=snap["version"],
                              source_id=snap["source"]["source_id"], source_name=snap["source"]["file_name"],
                              **_excerpt(snap)))
        sections.append(dict(**row, candidate_count=len(pool), selected_count=len(ids),
                             shortage=row["count"] - len(ids), items=items))
        evidence.append({"candidate_count": len(pool), "snapshots": hashes})

    total = sum(Decimal(str(row["score"])) * row["count"] for row in sections)
    requested = sum(row["count"] for row in sections)
    selected = sum(row["selected_count"] for row in sections)
    return dict(ready=requested == selected, requested_count=requested, selected_count=selected,
                total_score=float(total), preview_digest=export_content.digest([blueprint, evidence]),
                sections=sections)


def preview(conn, blueprint):
    """只读试配；多个来源、版本与题目查询处于同一 SQLite 读视图。"""
    blueprint = _normalize(blueprint)
    conn.execute("SAVEPOINT blueprint_preview")
    try:
        return _preview(conn, blueprint)
    finally:
        conn.execute("RELEASE blueprint_preview")


def _write_paper(conn, blueprint, result):
    now = paper._now()
    paper_id = conn.execute(
        "INSERT INTO papers(title, subject, template, answer_mode, status, created_by, created_at, updated_at)"
        " VALUES (?,?,?,?,?,?,?,?)", (blueprint["title"], blueprint.get("subject"), paper.DEFAULT_TEMPLATE, paper.DEFAULT_ANSWER_MODE,
                                    paper.DEFAULT_STATUS, paper.DEFAULT_AUTHOR, now, now)).lastrowid
    seq = 0
    for index, row in enumerate(result["sections"], 1):
        section_id = conn.execute(
            "INSERT INTO paper_sections(paper_id, name, seq) VALUES (?,?,?)",
            (paper_id, row["qtype"], index)).lastrowid
        for item in row["items"]:
            seq += 1
            snap = paper._snapshot_question(conn, item["question_id"])
            conn.execute(
                "INSERT INTO paper_questions(paper_id, section_id, question_id, question_version,"
                " seq, score, snapshot_json, added_at) VALUES (?,?,?,?,?,?,?,?)",
                (paper_id, section_id, snap["question_id"], snap["version"], seq, row["score"],
                 json.dumps(snap, ensure_ascii=False), now))
    diagnostics = export_content.inspect_paper(conn, paper_id)["diagnostics"]
    export_content.require_export_allowed(diagnostics, "答案解析版")
    return paper_id


def _confirm(conn, blueprint, request_id, preview_digest):
    conn.execute(
        "CREATE TABLE IF NOT EXISTS blueprint_requests (request_id TEXT PRIMARY KEY,"
        " fingerprint TEXT NOT NULL, paper_id INTEGER REFERENCES papers(id) ON DELETE SET NULL)")
    fingerprint = export_content.digest([blueprint, preview_digest])
    previous = conn.execute(
        "SELECT r.fingerprint, p.id AS paper_id FROM blueprint_requests r"
        " LEFT JOIN papers p ON p.id=r.paper_id WHERE r.request_id=?", (request_id,)).fetchone()
    if previous:
        if previous["fingerprint"] != fingerprint or previous["paper_id"] is None:
            raise BlueprintError(40909, "此确认请求已使用或对应试卷已删除，请重新发起组卷。")
        return dict(paper_id=previous["paper_id"], replayed=True)
    result = _preview(conn, blueprint)
    if not result["ready"]:
        raise BlueprintError(40907, "候选题不足，请调整要求并重新预览。", result)
    if result["preview_digest"] != preview_digest:
        raise BlueprintError(40908, "候选情况或选中题目已变化，请重新预览。", result)
    paper_id = _write_paper(conn, blueprint, result)
    conn.execute("INSERT INTO blueprint_requests(request_id, fingerprint, paper_id) VALUES (?,?,?)",
                 (request_id, fingerprint, paper_id))
    return dict(paper_id=paper_id, replayed=False)


def create(conn, request):
    """确认一个用户意图。成功结果由调用者提交，失败仅回滚本次操作。"""
    _fields(request, ("blueprint", "preview_digest", "request_id"), "确认请求")
    blueprint = _normalize(request["blueprint"])
    preview_digest, request_id = request["preview_digest"], request["request_id"]
    if not isinstance(preview_digest, str) or not re.fullmatch(r"[a-f0-9]{64}", preview_digest):
        raise BlueprintError(40010, "preview_digest 须为 64 位小写十六进制摘要。")
    if not isinstance(request_id, str) or not re.fullmatch(
            r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}", request_id):
        raise BlueprintError(40010, "request_id 须为标准 UUID。")
    started = not conn.in_transaction
    if started:
        conn.execute("BEGIN IMMEDIATE")
    conn.execute("SAVEPOINT blueprint_create")
    try:
        result = _confirm(conn, blueprint, str(UUID(request_id)), preview_digest)
    except BaseException:
        conn.execute("ROLLBACK TO blueprint_create")
        conn.execute("RELEASE blueprint_create")
        if started:
            conn.rollback()
        raise
    conn.execute("RELEASE blueprint_create")
    return result

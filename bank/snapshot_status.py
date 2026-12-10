"""试卷锁定版本与当前题目版本的只读比较。"""
# ---------------------------------------------------------------------------
# title: 试卷快照状态
# description: 按相同版本规则批量统计试卷陈旧项并定位单卷条目。
# author: 待补充
# version: 0.1.0
# category: 阶段3-组卷
# ---------------------------------------------------------------------------

import sqlite3


_STALE_ITEMS = """
    FROM paper_questions AS item
    LEFT JOIN questions AS q ON q.id = item.question_id
    WHERE (q.version IS NULL OR item.question_version IS NULL
           OR q.version != item.question_version)
"""


def stale_item_ids(conn: sqlite3.Connection, paper_id: int) -> set[int]:
    """返回该卷中已变更、缺题或缺版本的条目 ID。"""
    sql = "SELECT item.id " + _STALE_ITEMS + " AND item.paper_id = ?"
    return {row[0] for row in conn.execute(sql, (paper_id,))}


def stale_counts(conn: sqlite3.Connection, paper_ids: list[int]) -> dict[int, int]:
    """按页绑定试卷 ID，兼容 SQLite 参数数量限制及空列表。"""
    counts = {}
    for start in range(0, len(paper_ids), 500):
        batch = paper_ids[start:start + 500]
        binds = ",".join("?" for _ in batch)
        sql = ("SELECT item.paper_id, COUNT(*) " + _STALE_ITEMS
               + f" AND item.paper_id IN ({binds}) GROUP BY item.paper_id")
        counts.update(conn.execute(sql, batch))
    return counts

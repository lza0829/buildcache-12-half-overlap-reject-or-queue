from __future__ import annotations
import os
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from app.db import db
from app.services.common import now, row, rows

# 两笔并行未命中的编译在途时长（秒）。留足窗口让编译队读到“进行中”行。
COMPILE_SECONDS = float(os.environ.get("TWIN_COMPILE_SECONDS", "1.0"))

# 策钉页“并行未命合流听法”的两档权威取值（中文即页面选项，也是落库值）。
COALESCE = "合流一趟"
PARALLEL = "并行双趟"

MODE_ALIASES = {
    "合流一趟": COALESCE,
    "合流": COALESCE,
    "合并一趟": COALESCE,
    "合流": COALESCE,
    "coalesce": COALESCE,
    "merge": COALESCE,
    "single": COALESCE,
    "1": COALESCE,
    "并行双趟": PARALLEL,
    "并行": PARALLEL,
    "双趟": PARALLEL,
    "parallel": PARALLEL,
    "double": PARALLEL,
    "2": PARALLEL,
}

# 编译队里算作“在途”的任务态：主导趟为“进行中”，合流跟随笔为“合并等待”。
ACTIVE_STATES = ("进行中", "合并等待")


def normalize_mode(value: str | None) -> str:
    if value is None:
        return COALESCE
    key = str(value).strip()
    return MODE_ALIASES.get(key, MODE_ALIASES.get(key.lower(), COALESCE))


def current_mode() -> str:
    with db() as conn:
        pol = row(conn.execute("SELECT parallel_miss_mode FROM policy WHERE id=1").fetchone())
    return normalize_mode(pol.get("parallel_miss_mode") if pol else COALESCE)


def _compact_ts() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S")


def new_round_id(prefix: str) -> str:
    return f"{prefix}{_compact_ts()}-{uuid.uuid4().hex[:6]}"


# ---------------------------------------------------------------------------
# 进程内合流注册表：同一 (工程, 键) 的活动合流权威。
# 数据库是台账与落格的权威；注册表只负责让跟随笔等待主导趟收口。
# ---------------------------------------------------------------------------
class _Coord:
    def __init__(self, coord_id: int, project_id: int, key: str, mode: str, round_id: str,
                 leader_job_id: int):
        self.coord_id = coord_id
        self.project_id = project_id
        self.key = key
        self.mode = mode
        self.round_id = round_id
        self.leader_job_id = leader_job_id
        self.done = threading.Event()
        self.result: dict | None = None


_REGISTRY_LOCK = threading.RLock()
_ACTIVE: dict[tuple[int, str], _Coord] = {}


def _insert_event(project_id: int, kind: str, detail: str, round_id: str = "") -> int:
    with db() as conn:
        cur = conn.execute(
            "INSERT INTO events(project_id, kind, detail, round_id, at) VALUES (?,?,?,?,?)",
            (project_id, kind, detail, round_id, now()),
        )
        return int(cur.lastrowid)


def _insert_job(project_id: int, key: str, round_id: str, *, coord_id: int | None,
                pass_no: int, role: str, state: str, source: str) -> int:
    with db() as conn:
        cur = conn.execute(
            """
            INSERT INTO jobs(project_id, change_id, kind, state, cache_hit, target_key,
                             round_id, coord_id, pass_no, role, source, disposition, fingerprint, at)
            VALUES (?, NULL, '未命编译', ?, '否', ?, ?, ?, ?, ?, ?, '', '', ?)
            """,
            (project_id, state, key, round_id, coord_id, pass_no, role, source, now()),
        )
        return int(cur.lastrowid)


def _insert_coord(project_id: int, key: str, mode: str, round_id: str, leader_job_id: int | None) -> int:
    with db() as conn:
        cur = conn.execute(
            """
            INSERT INTO miss_coords(project_id, key_digest, round_id, mode, leader_job_id,
                                    status, created_at)
            VALUES (?,?,?,?,?, '编译中', ?)
            """,
            (project_id, key, round_id, mode, leader_job_id, now()),
        )
        return int(cur.lastrowid)


def clear_key_cells(project_id: int, key: str) -> int:
    """把某键当前有效格置作废（双发清场用，保证每轮都是真未命中起点）。"""
    with db() as conn:
        cur = conn.execute(
            "UPDATE cache_entries SET state='作废' WHERE project_id=? AND key_digest=? AND state='有效'",
            (project_id, key),
        )
        return cur.rowcount


# ---------------------------------------------------------------------------
# 核心：一笔并行未命中进入合流听法权威
# ---------------------------------------------------------------------------
def submit_miss(project_id: int, key: str, *, source: str = "命中判",
                round_id: str | None = None, pass_hint: int | None = None) -> dict:
    """提交一笔针对 (project_id, key) 的未命中编译。

    合流一趟：同键活动主导趟存在时，本笔成为“合并跟随”，等待并复用主导结果，
              绝不另开编译、绝不另落有效格。
    并行双趟：每笔都是独立主导趟，各自编译、各自落格、各自留成功迹。
    """
    t_enter = time.monotonic()
    round_id = round_id or new_round_id("MR")

    with _REGISTRY_LOCK:
        mode = current_mode()
        active = _ACTIVE.get((project_id, key))
        if mode == COALESCE and active is not None and not active.done.is_set():
            # —— 合流跟随笔：不抢编译，只挂到主导权威上等待 ——
            job_id = _insert_job(
                project_id, key, round_id, coord_id=active.coord_id, pass_no=2,
                role="合并跟随", state="合并等待", source=source,
            )
            ev_id = _insert_event(
                project_id, "未命入径",
                f"第2笔进入未命中路径·合并跟随 任务#{job_id}，挂到主导任务#{active.leader_job_id} 回合{round_id}",
                round_id,
            )
            follower = {
                "job_id": job_id, "event_id": ev_id, "role": "合并跟随", "pass_no": 2,
                "coord": active, "round_id": round_id, "mode": mode,
                "source": source, "t_enter": t_enter,
            }
        else:
            # —— 主导趟：合流时唯一编译；并行时每笔各开一趟 ——
            if mode == COALESCE:
                pass_no = 1
                role = "合流主导"
            else:
                pass_no = int(pass_hint or 1)
                role = f"并行第{pass_no}趟"
            coord_id = _insert_coord(project_id, key, mode, round_id, None)
            job_id = _insert_job(
                project_id, key, round_id, coord_id=coord_id, pass_no=pass_no,
                role=role, state="进行中", source=source,
            )
            with db() as conn:
                conn.execute("UPDATE miss_coords SET leader_job_id=? WHERE id=?", (job_id, coord_id))
            ev_id = _insert_event(
                project_id, "未命入径",
                f"第{pass_no}笔进入未命中路径·{role} 任务#{job_id}（听法={mode}）回合{round_id}",
                round_id,
            )
            coord = _Coord(coord_id, project_id, key, mode, round_id, job_id)
            _ACTIVE[(project_id, key)] = coord
            leader = {
                "job_id": job_id, "event_id": ev_id, "role": role, "pass_no": pass_no,
                "coord": coord, "round_id": round_id, "mode": mode,
                "source": source, "t_enter": t_enter,
            }

    if "follower" in locals():
        return _wait_follower(follower)
    return _run_leader(leader)


def _run_leader(leader: dict) -> dict:
    coord: _Coord = leader["coord"]
    pid, key, jid = coord.project_id, coord.key, leader["job_id"]
    round_id, mode = coord.round_id, coord.mode
    pass_no, role = leader["pass_no"], leader["role"]
    t_close = None
    try:
        # 模拟编译耗时：两笔并行必须能在对方收口前都处于在途。
        time.sleep(COMPILE_SECONDS)

        with db() as conn:
            pol = row(conn.execute("SELECT max_entries FROM policy WHERE id=1").fetchone())
            max_entries = int(pol["max_entries"]) if pol else 8
            depth = conn.execute(
                "SELECT COUNT(*) AS c FROM cache_entries WHERE project_id=? AND state='有效'",
                (pid,),
            ).fetchone()["c"]
            if depth >= max_entries:
                oldest = conn.execute(
                    "SELECT id FROM cache_entries WHERE project_id=? AND state='有效' ORDER BY id LIMIT 1",
                    (pid,),
                ).fetchone()
                if oldest:
                    conn.execute(
                        "UPDATE cache_entries SET state='驱逐' WHERE id=?", (oldest["id"],)
                    )

            fp = f"fp-{key[-8:]}-{jid}-{uuid.uuid4().hex[:4]}"
            size = 100 + (jid % 50)
            cur = conn.execute(
                "INSERT INTO cache_entries(project_id, key_digest, artifact_fp, size_kb, hits, state, round_id, at)"
                " VALUES (?,?,?,?,0,'有效',?,?)",
                (pid, key, fp, size, round_id, now()),
            )
            cid = int(cur.lastrowid)
            conn.execute(
                "INSERT INTO artifacts(project_id, job_id, name, fingerprint, size_kb, at)"
                " VALUES (?,?,?,?,?,?)",
                (pid, jid, f"out-{jid}.o", fp, size, now()),
            )
            if mode == COALESCE:
                disposition = f"合流主导·本趟唯一落格 格#{cid} 指纹{fp}"
                coord_status = "合流完成"
                close_detail = (
                    f"合流一趟收口：主导任务#{jid} 编译完成，落唯一有效格#{cid} 指纹{fp}；"
                    f"同键另一笔合并复用，不得另开格 回合{round_id}"
                )
            else:
                disposition = f"并行第{pass_no}趟·本趟落格 格#{cid} 指纹{fp}"
                coord_status = "并行完成"
                close_detail = (
                    f"并行双趟第{pass_no}趟收口：任务#{jid} 编译完成并落有效格#{cid} 指纹{fp} 回合{round_id}"
                )
            conn.execute(
                "UPDATE jobs SET state='完成', disposition=?, fingerprint=? WHERE id=?",
                (disposition, fp, jid),
            )
            conn.execute(
                "UPDATE miss_coords SET status=?, cache_entry_id=?, artifact_fp=?, closed_at=? WHERE id=?",
                (coord_status, cid, fp, now(), coord.coord_id),
            )
            close_ev = conn.execute(
                "INSERT INTO events(project_id, kind, detail, round_id, at) VALUES (?,?,?,?,?)",
                (pid, "编译落格", close_detail, round_id, now()),
            )
            close_ev_id = int(close_ev.lastrowid)

        t_close = time.monotonic()
        receipt = {
            "结果": "完成",
            "命中": "否",
            "任务ID": jid,
            "笔序": pass_no,
            "角色": role,
            "态": "完成",
            "去向": disposition,
            "缓存格ID": cid,
            "指纹": fp,
            "回合ID": round_id,
            "听法": mode,
            "进入事件ID": leader["event_id"],
            "收口事件ID": close_ev_id,
            "进入未命路径": True,
            "_t_enter": leader["t_enter"],
            "_t_close": t_close,
        }
        coord.result = receipt
        coord.done.set()
        with _REGISTRY_LOCK:
            if _ACTIVE.get((pid, key)) is coord:
                _ACTIVE.pop((pid, key), None)
        return receipt
    except Exception as exc:  # 编译失败也要给跟随笔确定去向，不得悬挂
        t_close = time.monotonic()
        err = f"{type(exc).__name__}: {exc}"
        with db() as conn:
            conn.execute(
                "UPDATE jobs SET state='失败', disposition=? WHERE id=?",
                (f"主导编译失败：{err}", jid),
            )
            conn.execute(
                "UPDATE miss_coords SET status='失败', closed_at=? WHERE id=?",
                (now(), coord.coord_id),
            )
            cur = conn.execute(
                "INSERT INTO events(project_id, kind, detail, round_id, at) VALUES (?,?,?,?,?)",
                (pid, "编译失败", f"主导任务#{jid} 失败：{err} 回合{round_id}", round_id, now()),
            )
            ev_id = int(cur.lastrowid)
        failure = {
            "结果": "失败", "命中": "否", "任务ID": jid, "笔序": pass_no, "角色": role,
            "态": "失败", "去向": f"主导编译失败：{err}", "缓存格ID": None, "指纹": "",
            "回合ID": round_id, "听法": mode, "进入事件ID": leader["event_id"],
            "收口事件ID": ev_id, "进入未命路径": True,
            "_t_enter": leader["t_enter"], "_t_close": t_close or time.monotonic(),
            "错误": err,
        }
        coord.result = failure
        coord.done.set()
        with _REGISTRY_LOCK:
            if _ACTIVE.get((pid, key)) is coord:
                _ACTIVE.pop((pid, key), None)
        return failure


def _wait_follower(f: dict) -> dict:
    coord: _Coord = f["coord"]
    jid = f["job_id"]
    round_id = f["round_id"]
    waited = coord.done.wait(timeout=COMPILE_SECONDS + 20)
    t_close = time.monotonic()
    leader_result = coord.result or {}
    if not waited or leader_result.get("结果") != "完成":
        reason = "等待主导趟超时" if not waited else f"主导趟未成功：{leader_result.get('错误', '')}"
        with db() as conn:
            conn.execute(
                "UPDATE jobs SET state='已取消', disposition=? WHERE id=?",
                (f"合流跟随笔取消：{reason}", jid),
            )
            cur = conn.execute(
                "INSERT INTO events(project_id, kind, detail, round_id, at) VALUES (?,?,?,?,?)",
                (coord.project_id, "合流取消",
                 f"合并跟随任务#{jid} 取消（{reason}）回合{round_id}", round_id, now()),
            )
            ev_id = int(cur.lastrowid)
        return {
            "结果": "取消", "命中": "否", "合流": True, "任务ID": jid, "笔序": 2,
            "角色": "合并跟随", "态": "已取消", "去向": reason, "缓存格ID": None, "指纹": "",
            "回合ID": round_id, "听法": coord.mode, "进入事件ID": f["event_id"],
            "收口事件ID": ev_id, "主导任务ID": coord.leader_job_id,
            "进入未命路径": True, "_t_enter": f["t_enter"], "_t_close": t_close,
        }

    leader_jid = leader_result["任务ID"]
    cid = leader_result["缓存格ID"]
    fp = leader_result["指纹"]
    disposition = f"合并到主导任务#{leader_jid}·复用格#{cid} 指纹{fp}（本笔未另开编译）"
    with db() as conn:
        conn.execute(
            "UPDATE jobs SET state='已合并', disposition=?, fingerprint=?, parent_job_id=? WHERE id=?",
            (disposition, fp, leader_jid, jid),
        )
        cur = conn.execute(
            "INSERT INTO events(project_id, kind, detail, round_id, at) VALUES (?,?,?,?,?)",
            (coord.project_id, "合流合并",
             f"第2笔合并到主导任务#{leader_jid}，复用有效格#{cid} 指纹{fp}；"
             f"仅一趟编译落一格 回合{round_id}",
             round_id, now()),
        )
        ev_id = int(cur.lastrowid)
    return {
        "结果": "合并收口", "命中": "否", "合流": True, "任务ID": jid, "笔序": 2,
        "角色": "合并跟随", "态": "已合并", "去向": disposition,
        "缓存格ID": cid, "指纹": fp, "回合ID": round_id, "听法": coord.mode,
        "进入事件ID": f["event_id"], "收口事件ID": ev_id,
        "主导任务ID": leader_jid,
        "进入未命路径": True, "_t_enter": f["t_enter"], "_t_close": t_close,
    }


def reconcile_stale() -> int:
    """进程启动时把上一进程遗留的在途行退回，避免永远挂在“进行中”。"""
    with db() as conn:
        cur1 = conn.execute(
            "UPDATE jobs SET state='已中断退回', "
            "disposition=CASE WHEN disposition='' THEN '服务重启，在途任务退回' ELSE disposition END "
            "WHERE state IN ('进行中','合并等待')"
        )
        cur2 = conn.execute(
            "UPDATE miss_coords SET status='中断退回', closed_at=? WHERE status='编译中'",
            (now(),),
        )
        return int(cur1.rowcount + cur2.rowcount)


# ---------------------------------------------------------------------------
# 读面：编译队在途、单键对账
# ---------------------------------------------------------------------------
def list_active_jobs(project_id: int, key: str | None = None) -> dict:
    sql = "SELECT * FROM jobs WHERE project_id=? AND state IN ('进行中','合并等待')"
    params: list = [project_id]
    if key:
        sql += " AND target_key=?"
        params.append(key)
    sql += " ORDER BY id DESC"
    with db() as conn:
        lst = rows(conn.execute(sql, params).fetchall())
    return {
        "列表": lst,
        "进行中条数": len(lst),
        "编译进行中条数": sum(1 for x in lst if x["state"] == "进行中"),
        "合并等待条数": sum(1 for x in lst if x["state"] == "合并等待"),
    }


def _job_brief(j: dict) -> dict:
    return {
        "任务ID": j["id"], "种类": j["kind"], "态": j["state"], "角色": j["role"],
        "来源": j["source"], "目标键": j["target_key"], "笔序": j["pass_no"],
        "去向": j["disposition"], "指纹": j["fingerprint"], "回合ID": j["round_id"],
        "coord_id": j["coord_id"], "父任务ID": j["parent_job_id"], "时间": j["at"],
    }


def reconcile_key(project_id: int, key: str, round_id: str | None = None) -> dict:
    mode = current_mode()
    with db() as conn:
        jobs = rows(conn.execute(
            "SELECT * FROM jobs WHERE project_id=? AND target_key=? ORDER BY id",
            (project_id, key),
        ).fetchall())
        cells = rows(conn.execute(
            "SELECT * FROM cache_entries WHERE project_id=? AND key_digest=? ORDER BY id",
            (project_id, key),
        ).fetchall())
        coords = rows(conn.execute(
            "SELECT * FROM miss_coords WHERE project_id=? AND key_digest=? ORDER BY id",
            (project_id, key),
        ).fetchall())
        round_ids = {r["round_id"] for r in jobs if r["round_id"]}
        round_ids |= {c["round_id"] for c in cells if c["round_id"]}
        round_ids |= {c["round_id"] for c in coords if c["round_id"]}
        if round_id:
            round_ids = {round_id}
        events = []
        if round_ids:
            placeholders = ",".join("?" for _ in round_ids)
            events = rows(conn.execute(
                f"SELECT * FROM events WHERE project_id=? AND round_id IN ({placeholders}) ORDER BY id",
                [project_id, *sorted(round_ids)],
            ).fetchall())

    valid_cells = [c for c in cells if c["state"] == "有效"]
    round_jobs = [j for j in jobs if (not round_id or j["round_id"] == round_id)]
    round_cells = [c for c in cells if (not round_id or c["round_id"] == round_id)]
    success_passes = [
        _job_brief(j) for j in round_jobs
        if j["state"] == "完成" and j["fingerprint"]
    ]
    merged_pens = [_job_brief(j) for j in round_jobs if j["state"] == "已合并"]
    return {
        "听法": mode,
        "工程ID": project_id,
        "键摘要": key,
        "回合ID": round_id,
        "有效格数": len(valid_cells),
        "有效格": [
            {"缓存格ID": c["id"], "指纹": c["artifact_fp"], "KB": c["size_kb"],
             "命中": c["hits"], "回合ID": c["round_id"], "时间": c["at"]}
            for c in valid_cells
        ],
        "落格总行数": len(cells),
        "本轮落格次数": len(round_cells),
        "本轮任务": [_job_brief(j) for j in round_jobs],
        "本轮成功趟": success_passes,
        "本轮合并笔": merged_pens,
        "合流轮次": [
            {"coordID": c["id"], "mode": c["mode"], "状态": c["status"],
             "主导任务ID": c["leader_job_id"], "缓存格ID": c["cache_entry_id"],
             "指纹": c["artifact_fp"], "回合ID": c["round_id"]}
            for c in coords[-10:]
        ],
        "台账事件": [
            {"事件ID": e["id"], "种类": e["kind"], "详情": e["detail"],
             "回合ID": e["round_id"], "时间": e["at"]}
            for e in events
        ],
    }


def parallel_state(project_id: int, key: str, round_id: str | None = None) -> dict:
    active = list_active_jobs(project_id, key)
    if round_id is None:
        with db() as conn:
            rowj = conn.execute(
                "SELECT round_id FROM jobs WHERE project_id=? AND target_key=? ORDER BY id DESC LIMIT 1",
                (project_id, key),
            ).fetchone()
        round_id = rowj["round_id"] if rowj and rowj["round_id"] else None
    recon = reconcile_key(project_id, key, round_id)
    return {
        "听法": recon["听法"],
        "工程ID": project_id,
        "键摘要": key,
        "回合ID": round_id,
        "进行中任务": active["列表"],
        "进行中条数": active["进行中条数"],
        "编译进行中条数": active["编译进行中条数"],
        "合并等待条数": active["合并等待条数"],
        "对账": recon,
    }


# ---------------------------------------------------------------------------
# 产品夹具：一键双发（同键两笔并行未命中，带在途采样与重叠证明）
# ---------------------------------------------------------------------------
def _strip_receipt(r: dict) -> dict:
    return {k: v for k, v in r.items() if not k.startswith("_")}


def _monitor_active(project_id: int, keys: list[str], peak: dict, stop: threading.Event) -> None:
    placeholders = ",".join("?" for _ in keys)
    while not stop.is_set():
        try:
            with db() as conn:
                rs = conn.execute(
                    f"SELECT id, state, role, target_key FROM jobs "
                    f"WHERE project_id=? AND target_key IN ({placeholders}) "
                    f"AND state IN ('进行中','合并等待') ORDER BY id",
                    [project_id, *keys],
                ).fetchall()
            ids = [r["id"] for r in rs]
            if len(ids) > peak["进行中条数"]:
                peak["进行中条数"] = len(ids)
                peak["任务ID"] = ids
                peak["明细"] = [dict(r) for r in rs]
            peak["采样次数"] += 1
        except Exception:
            pass
        stop.wait(0.03)


def double_send(project_id: int, key: str, *, clear_first: bool = False) -> dict:
    if clear_first:
        clear_key_cells(project_id, key)
    mode = current_mode()
    round_id = new_round_id("DS")
    peak = {"进行中条数": 0, "任务ID": [], "明细": [], "采样次数": 0}
    stop_mon = threading.Event()
    mon = threading.Thread(target=_monitor_active, args=(project_id, [key], peak, stop_mon), daemon=True)
    mon.start()

    results: list[dict | None] = [None, None]
    barrier = threading.Barrier(2)

    def pen(index: int, hint: int) -> None:
        barrier.wait(timeout=10)  # 两笔同刻放行，保证“都在对方收口前发出”
        results[index] = submit_miss(
            project_id, key, source="一键双发", round_id=round_id, pass_hint=hint
        )

    try:
        with ThreadPoolExecutor(max_workers=2) as ex:
            f0 = ex.submit(pen, 0, 1)
            f1 = ex.submit(pen, 1, 2)
            f0.result(timeout=30)
            f1.result(timeout=30)
    finally:
        stop_mon.set()
        mon.join(timeout=2)

    r0, r1 = results[0] or {}, results[1] or {}
    enters = sorted([(r0.get("_t_enter", 0.0), 1), (r1.get("_t_enter", 0.0), 2)])
    closes = sorted([(r0.get("_t_close", 0.0), 1), (r1.get("_t_close", 0.0), 2)])
    overlap = max(r0.get("_t_enter", 0.0), r1.get("_t_enter", 0.0)) < min(
        r0.get("_t_close", 0.0), r1.get("_t_close", 0.0)
    )
    recon = reconcile_key(project_id, key, round_id)
    return {
        "结果": "双发完成",
        "夹具": "一键双发",
        "工程ID": project_id,
        "键摘要": key,
        "回合ID": round_id,
        "听法": mode,
        "两笔": [_strip_receipt(r0), _strip_receipt(r1)],
        "重叠在途": overlap,
        "进入序": [idx for _, idx in enters],
        "收口序": [idx for _, idx in closes],
        "在途峰值": {
            "进行中条数": peak["进行中条数"],
            "任务ID": peak["任务ID"],
            "明细": peak["明细"],
            "采样次数": peak["采样次数"],
        },
        "对账": recon,
    }


def control_bag(project_id: int, keys: list[str]) -> dict:
    """对照袋：不同键各发一笔未命中，证明听法不会全局禁并行。"""
    keys = [k for k in keys if k]
    bag_id = new_round_id("CB")
    peak = {"进行中条数": 0, "任务ID": [], "明细": [], "采样次数": 0}
    stop_mon = threading.Event()
    mon = threading.Thread(target=_monitor_active, args=(project_id, keys, peak, stop_mon), daemon=True)
    mon.start()

    results: dict[str, dict] = {}
    barrier = threading.Barrier(len(keys))

    def run_key(k: str, idx: int) -> None:
        barrier.wait(timeout=10)
        results[k] = submit_miss(
            project_id, k, source="对照袋", round_id=f"{bag_id}-K{idx + 1}", pass_hint=1
        )

    try:
        with ThreadPoolExecutor(max_workers=max(2, len(keys))) as ex:
            futs = [ex.submit(run_key, k, i) for i, k in enumerate(keys)]
            for f in futs:
                f.result(timeout=30)
    finally:
        stop_mon.set()
        mon.join(timeout=2)

    receipts = []
    for i, k in enumerate(keys):
        r = results.get(k, {})
        recon = reconcile_key(project_id, k, f"{bag_id}-K{i + 1}")
        receipts.append({
            "键摘要": k,
            "回执": _strip_receipt(r),
            "有效格数": recon["有效格数"],
            "本轮落格次数": recon["本轮落格次数"],
            "指纹": r.get("指纹", ""),
            "任务ID": r.get("任务ID"),
        })
    enters = [r.get("_t_enter", 0.0) for r in results.values()]
    closes = [r.get("_t_close", 0.0) for r in results.values()]
    overlap = bool(enters and closes and max(enters) < min(closes))
    return {
        "结果": "对照袋完成",
        "夹具": "对照袋双键",
        "工程ID": project_id,
        "袋ID": bag_id,
        "听法": current_mode(),
        "对照": receipts,
        "多键同时在途": overlap,
        "在途峰值": {
            "进行中条数": peak["进行中条数"],
            "任务ID": peak["任务ID"],
            "明细": peak["明细"],
            "采样次数": peak["采样次数"],
        },
    }

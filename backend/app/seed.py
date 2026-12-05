from __future__ import annotations
from datetime import datetime, timezone
from app.db import db, init_schema, migrate
from app.services.parallel import reconcile_stale


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def seed_if_empty() -> None:
    with db() as conn:
        init_schema(conn)
        migrate(conn)
        n = conn.execute("SELECT COUNT(*) AS c FROM projects").fetchone()["c"]
        if n:
            # 已有数据：迁移/建表已完成，播种跳过；但启动清退仍要在 with 外执行。
            pass
        else:
            t = now()
            conn.execute("INSERT INTO projects(id, name, active) VALUES (1, '构工甲', '是')")
            conn.execute("INSERT INTO projects(id, name, active) VALUES (2, '构工乙', '是')")
            conn.executemany(
                "INSERT INTO modules(id, project_id, name, path) VALUES (?,?,?,?)",
                [
                    (1, 1, "核心库", "src/core"),
                    (2, 1, "工具层", "src/util"),
                    (3, 2, "边缘包", "pkg/edge"),
                ],
            )
            # 上限放宽到 64，避免并行双发/对照袋多轮落格触发满员驱逐搅账；
            # parallel_miss_mode 为策钉页新加的“并行未命合流听法”，默认合流一趟。
            conn.execute(
                "INSERT INTO policy(id, max_entries, ttl_min, auto_invalidate, freeze, parallel_miss_mode)"
                " VALUES (1, 64, 60, '是', '否', '合流一趟')"
            )
            conn.executemany(
                "INSERT INTO cache_entries(id, project_id, key_digest, artifact_fp, size_kb, hits, state, round_id, at)"
                " VALUES (?,?,?,?,?,?,?,'',?)",
                [
                    (1, 1, "dig-core-01", "fp-a11", 420, 3, "有效", t),
                    (2, 1, "dig-util-02", "fp-b22", 180, 1, "有效", t),
                    (3, 2, "dig-edge-01", "fp-c33", 260, 0, "有效", t),
                ],
            )
            conn.executemany(
                "INSERT INTO artifacts(id, project_id, job_id, name, fingerprint, size_kb, at) VALUES (?,?,?,?,?,?,?)",
                [
                    (1, 1, None, "core.o", "fp-a11", 420, t),
                    (2, 1, None, "util.o", "fp-b22", 180, t),
                    (3, 2, None, "edge.o", "fp-c33", 260, t),
                ],
            )
            conn.execute(
                "INSERT INTO verify_proj(id, project_id, kind, projection, at) VALUES (1, 1, '缓存深度', '深度正常可复用', ?)",
                (t,),
            )
            conn.execute(
                "INSERT INTO events(project_id, kind, detail, round_id, at) VALUES (1, '种子', '初始缓存三格；策钉含并行未命合流听法', '', ?)",
                (t,),
            )
    # 每次进程启动都把上一进程遗留的在途编译退回（首次播种时本就没有在途行，
    # 对存量库重启则是幽灵行清退的关键一步），保证编译队不挂幽灵进行中行。
    reconcile_stale()

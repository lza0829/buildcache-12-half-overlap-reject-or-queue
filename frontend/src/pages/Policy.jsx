import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, MODES } from "../api";

const MODE_COPY = {
  合流一趟: {
    tag: "COALESCE · 一趟编译",
    desc: "同键两笔并行未命中只允许一趟编译进行，最终只落一枚有效缓存格。",
    rules: [
      "一笔为「合流主导」编译并落唯一有效格、留唯一指纹配对；",
      "另一笔必须可核为「合并等待 → 已合并」（或取消），指向主导任务与同一格；",
      "不得另开第二枚有效格，不得出现第二枚有效指纹配对。",
    ],
  },
  并行双趟: {
    tag: "PARALLEL · 双趟编译",
    desc: "同键两笔都各自进入可核的编译进行中，允许两趟都跑完并各自落格。",
    rules: [
      "两笔各建任务行（并行第1趟 / 并行第2趟），在途峰值可抄到 2 条；",
      "最终有效集合与产物史保留两条成功迹、两枚不同指纹并各对一个任务 ID；",
      "允许后写覆盖旧格，但第二笔不得被直接拒绝后永不运行。",
    ],
  },
};

export default function Policy() {
  const [p, setP] = useState(null);
  const [savedAt, setSavedAt] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const d = await api.policy();
    setP(d);
  };
  useEffect(() => {
    load().catch((e) => setErr(String(e)));
  }, []);

  const mode = p ? p["并行未命合流听法"] || p.parallel_miss_mode || "合流一趟" : "合流一趟";

  const save = async () => {
    setSaving(true);
    setErr("");
    try {
      const r = await api.setPolicy({
        上限条数: Number(p.max_entries),
        TTL分钟: Number(p.ttl_min),
        自动作废: p.auto_invalidate,
        冻结: p.freeze,
        并行未命合流听法: mode,
      });
      setP(r);
      setSavedAt(new Date().toLocaleTimeString());
    } catch (e) {
      setErr(String(e));
    } finally {
      setSaving(false);
    }
  };

  if (!p) return <div>加载中…</div>;

  return (
    <div>
      <h1>策钉页</h1>
      <p className="lead">
        缓存上限、TTL、自动作废与冻结。其中「并行未命合流听法」是 twin-miss-key
        两笔并行未命中的<strong>唯一合流权威</strong>：拨档后对同键再打同构双发，任务成功数与落格数必须随之反转。
      </p>

      <div className="panel pin-hero">
        <div className="pin-head">
          <div>
            <div className="pin-kicker">NEW POLICY PIN · 唯一权威</div>
            <h2 className="pin-title">并行未命合流听法</h2>
          </div>
          <span className={"mode-badge " + (mode === "并行双趟" ? "m-parallel" : "m-coalesce")}>
            {mode}
          </span>
        </div>

        <div className="mode-options" role="radiogroup" aria-label="并行未命合流听法">
          {MODES.map((m) => {
            const copy = MODE_COPY[m];
            const active = mode === m;
            return (
              <button
                type="button"
                key={m}
                role="radio"
                aria-checked={active}
                className={"mode-card" + (active ? " active" : "") + (m === "并行双趟" ? " is-parallel" : "")}
                onClick={() => setP({ ...p, 并行未命合流听法: m, parallel_miss_mode: m })}
              >
                <div className="mode-card-top">
                  <span className="mode-name">{m}</span>
                  <span className="mode-tag">{copy.tag}</span>
                </div>
                <p className="mode-desc">{copy.desc}</p>
                <ul className="mode-rules">
                  {copy.rules.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>

        <div className="row" style={{ marginTop: 14 }}>
          <button onClick={save} disabled={saving}>
            {saving ? "保存中…" : "保存策钉"}
          </button>
          <button className="secondary" onClick={load}>重新读取</button>
          <Link className="link-btn" to="/twin">前往双发台核账 →</Link>
          <Link className="link-btn" to="/jobs">查看编译队任务行 →</Link>
          {savedAt && <span className="save-ok">已保存并落库（{savedAt}）；整页重进/重启后仍在</span>}
          {err && <span className="save-err">{err}</span>}
        </div>
        <div className="pin-note">
          说明：该钉在每次双发/并发命中判开轮时读取并快照到回合；同一回合内两笔共用同一听法，
          拨档只影响之后新起的回合。上限条数用于防止满员驱逐搅账（建议 ≥ 200），它不能代替本钉。
        </div>
      </div>

      <div className="panel">
        <h2 className="section-h">常规策钉</h2>
        <div className="row">
          <label>上限条数
            <input type="number" value={p.max_entries}
              onChange={(e) => setP({ ...p, max_entries: e.target.value })} />
          </label>
          <label>TTL分钟
            <input type="number" value={p.ttl_min}
              onChange={(e) => setP({ ...p, ttl_min: e.target.value })} />
          </label>
          <label>自动作废
            <select value={p.auto_invalidate}
              onChange={(e) => setP({ ...p, auto_invalidate: e.target.value })}>
              <option>是</option><option>否</option>
            </select>
          </label>
          <label>冻结
            <select value={p.freeze}
              onChange={(e) => setP({ ...p, freeze: e.target.value })}>
              <option>否</option><option>是</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}

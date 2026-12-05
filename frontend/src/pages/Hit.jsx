import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";

function ReceiptLine({ r, i }) {
  if (!r) return null;
  return (
    <div className={"pen-card " + (r.态 === "完成" && !r.合流 ? "pen-ok" : r.态 === "已合并" || r.合流 ? "pen-merge" : "pen-live")}>
      <div className="pen-head">
        <span className="pen-id">同刻入口 #{i + 1} · 任务 {r.任务ID ?? "—"}</span>
        <span className={"badge " + (r.态 === "完成" ? "b-ok" : r.态 === "已合并" ? "b-merge" : "b-mute")}>{r.态 || r.结果}</span>
      </div>
      <div className="pen-role">{r.角色 || "普通命中判"} · 命中={r.命中} · 听法={r.听法 || "—"}</div>
      <div className="pen-row"><span>去向</span><code>{r.去向 || r.说明 || "—"}</code></div>
      {r.缓存格ID != null && <div className="pen-row"><span>格/指纹</span><code>#{r.缓存格ID} · {r.指纹 || "—"}</code></div>}
    </div>
  );
}

export default function Hit() {
  const [projects, setProjects] = useState([]);
  const [pid, setPid] = useState(1);
  const [key, setKey] = useState("dig-core-01");
  const [force, setForce] = useState(false);
  const [msg, setMsg] = useState("");

  const [twinKey, setTwinKey] = useState("twin-miss-key");
  const [dualBusy, setDualBusy] = useState(false);
  const [dual, setDual] = useState(null);
  const [dualErr, setDualErr] = useState("");

  useEffect(() => {
    api.projects().then((d) => setProjects(d.列表 || [])).catch(console.error);
  }, []);

  const go = async () => {
    setMsg("裁决中…");
    try {
      const r = await api.hit({ 工程ID: pid, 键摘要: key, 强制未命中: force });
      setMsg(JSON.stringify(r, null, 2));
    } catch (e) {
      setMsg(String(e));
    }
  };

  // 双入口同确认：两个 HTTP 调用在同一刻发出，服务端按策钉档位裁决合流/并行。
  const dualHit = async () => {
    const k = twinKey.trim() || "twin-miss-key";
    setDualBusy(true); setDual(null); setDualErr("");
    const callOne = () => api.hit({ 工程ID: pid, 键摘要: k, 强制未命中: false });
    try {
      const [r1, r2] = await Promise.all([callOne(), callOne()]);
      setDual([r1, r2]);
    } catch (e) {
      setDualErr(String(e));
    } finally {
      setDualBusy(false);
    }
  };

  const shapeHint = dual
    ? (dual.some((r) => r.合流 || r.结果 === "合并收口")
        ? "本对调用走的是「合流一趟」形态：一笔主导完成、一笔合并收口，只落一格。"
        : dual.filter((r) => r.结果 === "完成").length === 2
          ? "本对调用走的是「并行双趟」形态：两笔都完成、各有任务/指纹/格。"
          : "本对返回形态异常，请去双发台/编译队核对。")
    : "";

  return (
    <div>
      <h1>命中判</h1>
      <p className="lead">按键摘要裁决命中复用或未命中落格；未命中的同键并发进入「并行未命合流听法」权威。</p>

      <div className="panel">
        <h2 className="section-h">单笔裁决</h2>
        <div className="row">
          <label>工程
            <select value={pid} onChange={(e) => setPid(Number(e.target.value))}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}（id={p.id}）</option>)}
              {projects.length === 0 && <option value={1}>构工甲（id=1）</option>}
            </select>
          </label>
          <label>键摘要<input value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <label>强制未命中
            <select value={force ? "是" : "否"} onChange={(e) => setForce(e.target.value === "是")}>
              <option>否</option><option>是</option>
            </select>
          </label>
          <button onClick={go}>裁决</button>
        </div>
        {msg && <div className="msg">{msg}</div>}
      </div>

      <div className="panel fixture-panel">
        <h2 className="section-h">twin-miss-key · 双入口同确认（两笔并发 /命中判）</h2>
        <p className="lead" style={{ marginBottom: 12 }}>
          不经过一键双发夹具，直接从命中判入口同一刻发出两笔未命中裁决 —— 与夹具遵守同一枚策钉。
          当前档位：<Link to="/policy">策钉页「并行未命合流听法」</Link>（可在策钉页或
          <Link to="/twin"> 双发台 </Link>拨档后再打，任务数/落格数应反转）。
        </p>
        <div className="row">
          <label>键摘要<input value={twinKey} onChange={(e) => setTwinKey(e.target.value)} style={{ minWidth: 240 }} /></label>
          <button onClick={dualHit} disabled={dualBusy}>{dualBusy ? "两笔同发中…" : "⚡ 同刻发出两笔命中判"}</button>
          <Link className="link-btn" to="/twin">用一键双发+全程采样核账 →</Link>
        </div>
        {dualErr && <div className="msg msg-err">{dualErr}</div>}
        {dual && (
          <>
            <div className={"msg " + (shapeHint.includes("异常") ? "msg-err" : "")}>{shapeHint}</div>
            <div className="pen-grid">
              {dual.map((r, i) => <ReceiptLine key={i} r={r} i={i} />)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

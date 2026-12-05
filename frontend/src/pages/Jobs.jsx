import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";

function stateBadge(state) {
  const map = {
    完成: "b-ok",
    已合并: "b-merge",
    进行中: "b-run",
    合并等待: "b-wait",
    已取消: "b-dead",
    失败: "b-dead",
    已中断退回: "b-dead",
  };
  return <span className={"badge " + (map[state] || "b-mute")}>{state}</span>;
}

function PenCard({ p }) {
  return (
    <div className={"pen-card " + (p.态 === "完成" ? "pen-ok" : p.态 === "已合并" ? "pen-merge" : "pen-live")}>
      <div className="pen-head">
        <span className="pen-id">任务 #{p.任务ID}</span>
        {stateBadge(p.态)}
      </div>
      <div className="pen-role">{p.角色 || "—"} · 第 {p.笔序 ?? "?"} 笔</div>
      <div className="pen-row"><span>去向</span><code>{p.去向 || "—"}</code></div>
      <div className="pen-row"><span>缓存格</span><code>{p.缓存格ID ?? "—"}</code></div>
      <div className="pen-row"><span>指纹</span><code className="fp">{p.指纹 || "—"}</code></div>
      {p.主导任务ID ? <div className="pen-row"><span>主导任务</span><code>#{p.主导任务ID}（本笔合并复用，未另开编译）</code></div> : null}
      {p.合流 ? <div className="pen-tag">合流跟随笔</div> : null}
      {p.进入未命路径 ? <div className="pen-tag pen-tag-in">已进入未命路径 ✓</div> : null}
    </div>
  );
}

export default function Jobs() {
  const [projects, setProjects] = useState([]);
  const [pid, setPid] = useState(1);
  const [jobs, setJobs] = useState([]);
  const [active, setActive] = useState({ 列表: [], 进行中条数: 0, 编译进行中条数: 0, 合并等待条数: 0 });
  const [key, setKey] = useState("twin-miss-key");
  const [clearFirst, setClearFirst] = useState(false);
  const [busy, setBusy] = useState(false);
  const [double, setDouble] = useState(null);
  const [err, setErr] = useState("");
  const timer = useRef(null);

  const load = useCallback(async () => {
    try {
      const [j, a] = await Promise.all([api.jobs(pid), api.activeJobs(pid)]);
      setJobs(j.列表 || []);
      setActive(a);
      setErr("");
    } catch (e) {
      setErr(String(e));
    }
  }, [pid]);

  useEffect(() => {
    api.projects().then((d) => setProjects(d.列表 || [])).catch(console.error);
  }, []);

  useEffect(() => {
    load();
    timer.current = setInterval(load, 1500);
    return () => clearInterval(timer.current);
  }, [load]);

  const runDouble = async () => {
    setBusy(true);
    setErr("");
    setDouble(null);
    try {
      const r = await api.doubleSend({ 工程ID: pid, 键摘要: key.trim() || "twin-miss-key", 清场: clearFirst });
      setDouble(r);
      await load();
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  const peak = double?.在途峰值;

  return (
    <div>
      <h1>编译队</h1>
      <p className="lead">
        所有未命编译任务行在此留痕：合流一趟下一笔主导完成、一笔合并等待后「已合并」；
        并行双趟下两笔各自「进行中 → 完成」并各落一格。页面每 1.5 秒自动抄录在途行。
      </p>

      <div className="row">
        <label>工程
          <select value={pid} onChange={(e) => setPid(Number(e.target.value))}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}（id={p.id}）</option>)}
            {projects.length === 0 && <option value={1}>构工甲（id=1）</option>}
          </select>
        </label>
        <button className="secondary" onClick={load}>立即刷新</button>
        <Link className="link-btn" to="/twin">打开双发台（全账/台账/对照袋）→</Link>
      </div>

      <div className="kpi">
        <div className="cell"><div className="n">{active.进行中条数}</div><div className="l">在途任务条数（进行中+合并等待）</div></div>
        <div className="cell"><div className="n" style={{ color: "var(--warm)" }}>{active.编译进行中条数}</div><div className="l">编译进行中（真在编译）</div></div>
        <div className="cell"><div className="n" style={{ color: "#7a5c00" }}>{active.合并等待条数}</div><div className="l">合并等待（合流跟随笔）</div></div>
        <div className="cell"><div className="n">{jobs.length}</div><div className="l">最近任务行（最多40）</div></div>
      </div>

      <div className="panel">
        <div className="panel-title-row">
          <h2 className="section-h" style={{ margin: 0 }}>在途任务实时抄录</h2>
          <span className={"live-pill" + (active.进行中条数 > 0 ? " live-on" : "")}>
            <span className="live-dot" /> {active.进行中条数 > 0 ? "LIVE" : "空闲"}
          </span>
        </div>
        {active.列表.length === 0 ? (
          <div className="empty-line">当前没有「进行中 / 合并等待」任务行（无幽灵悬挂）。</div>
        ) : (
          <table>
            <thead><tr><th>任务ID</th><th>目标键</th><th>角色</th><th>态</th><th>笔序</th><th>来源</th><th>时间</th></tr></thead>
            <tbody>
              {active.列表.map((x) => (
                <tr key={x.id} className="row-live">
                  <td><strong>#{x.id}</strong></td>
                  <td><code>{x.target_key || "—"}</code></td>
                  <td>{x.role || "—"}</td>
                  <td>{stateBadge(x.state)}</td>
                  <td>{x.pass_no ?? "—"}</td>
                  <td>{x.source || "—"}</td>
                  <td className="muted">{x.at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel fixture-panel">
        <h2 className="section-h">产品夹具 · 一键双发（同键两笔并行未命中）</h2>
        <div className="row">
          <label>目标键摘要
            <input value={key} onChange={(e) => setKey(e.target.value)} style={{ minWidth: 260 }} />
          </label>
          <label className="check-label">
            <input type="checkbox" checked={clearFirst} onChange={(e) => setClearFirst(e.target.checked)} />
            双发前作废该键有效格（清场）
          </label>
          <button onClick={runDouble} disabled={busy}>{busy ? "双发进行中…" : "⚡ 一键双发未命中"}</button>
        </div>
        {err && <div className="msg msg-err">{err}</div>}
        {double && (
          <div className="double-result">
            <div className="row meta-row">
              <span className="meta-chip">听法：<strong>{double.听法}</strong></span>
              <span className="meta-chip">回合：<code>{double.回合ID}</code></span>
              <span className="meta-chip">重叠在途：<strong className={double.重叠在途 ? "ok-text" : "err-text"}>{String(double.重叠在途)}</strong></span>
              <span className="meta-chip">进入序：{JSON.stringify(double.进入序)}</span>
              <span className="meta-chip">收口序：{JSON.stringify(double.收口序)}</span>
              <span className="meta-chip">峰值条数：<strong>{peak?.进行中条数 ?? "—"}</strong>（任务 {JSON.stringify(peak?.任务ID || [])}，采样 {peak?.采样次数 ?? 0} 次）</span>
            </div>
            <div className="pen-grid">
              {double.两笔.map((p, i) => <PenCard key={i} p={p} />)}
            </div>
            <div className="msg">
              本轮对账：有效格数 {double.对账?.有效格数} ｜ 本轮落格 {double.对账?.本轮落格次数} ｜
              成功趟 {double.对账?.本轮成功趟?.length} ｜ 合并笔 {double.对账?.本轮合并笔?.length}
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <h2 className="section-h">任务行全账（含目标键 / 回合 / 角色 / 去向 / 指纹）</h2>
        <div style={{ overflowX: "auto" }}>
          <table className="jobs-table">
            <thead>
              <tr>
                <th>ID</th><th>时间</th><th>种类</th><th>目标键</th><th>回合</th><th>笔</th>
                <th>角色</th><th>态</th><th>命中</th><th>来源</th><th>去向 / 指纹</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((x) => (
                <tr key={x.id} className={x.target_key === "twin-miss-key" ? "row-twin" : ""}>
                  <td><strong>#{x.id}</strong>{x.parent_job_id ? <div className="sub-line">父#{x.parent_job_id}</div> : null}</td>
                  <td className="muted nowrap">{x.at}</td>
                  <td>{x.kind}</td>
                  <td><code>{x.target_key || "—"}</code></td>
                  <td><code className="round-id">{x.round_id || "—"}</code></td>
                  <td>{x.pass_no === 0 ? "—" : x.pass_no}</td>
                  <td>{x.role || "—"}</td>
                  <td>{stateBadge(x.state)}</td>
                  <td>{x.cache_hit}</td>
                  <td>{x.source || "—"}</td>
                  <td className="disposition-cell">
                    {x.disposition ? <div>{x.disposition}</div> : <span className="muted">—</span>}
                    {x.fingerprint ? <code className="fp">{x.fingerprint}</code> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

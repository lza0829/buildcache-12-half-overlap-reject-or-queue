import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, MODES } from "../api";

function Badge({ state }) {
  const map = {
    完成: "b-ok", 已合并: "b-merge", 进行中: "b-run", 合并等待: "b-wait",
    已取消: "b-dead", 失败: "b-dead", 已中断退回: "b-dead",
  };
  return <span className={"badge " + (map[state] || "b-mute")}>{state || "—"}</span>;
}

function PenCard({ p }) {
  return (
    <div className={"pen-card " + (p.态 === "完成" ? "pen-ok" : p.态 === "已合并" ? "pen-merge" : "pen-live")}>
      <div className="pen-head">
        <span className="pen-id">任务 #{p.任务ID}</span>
        <Badge state={p.态} />
      </div>
      <div className="pen-role">{p.角色 || "—"} · 第 {p.笔序 ?? "?"} 笔{p.来源 ? ` · 来源 ${p.来源}` : ""}</div>
      <div className="pen-row"><span>去向</span><code>{p.去向 || "—"}</code></div>
      <div className="pen-row"><span>缓存格</span><code>{p.缓存格ID ?? "—"}</code></div>
      <div className="pen-row"><span>指纹</span><code className="fp">{p.指纹 || "—"}</code></div>
      {p.主导任务ID ? <div className="pen-row"><span>主导</span><code>#{p.主导任务ID} · 复用同格同指纹，未另开编译</code></div> : null}
      <div className="pen-tags">
        {p.进入未命路径 ? <span className="pen-tag pen-tag-in">两笔均进入未命路径 ✓</span> : null}
        {p.合流 ? <span className="pen-tag">合流跟随/等待收口</span> : null}
      </div>
    </div>
  );
}

export default function Twin() {
  const [projects, setProjects] = useState([]);
  const [pid, setPid] = useState(1);
  const [key, setKey] = useState("twin-miss-key");
  const [clearFirst, setClearFirst] = useState(false);

  const [mode, setMode] = useState("合流一趟");
  const [modeMsg, setModeMsg] = useState("");

  const [preCells, setPreCells] = useState(null);
  const [preAt, setPreAt] = useState("");

  const [running, setRunning] = useState(false);
  const [samples, setSamples] = useState([]);
  const [result, setResult] = useState(null);

  const [recon, setRecon] = useState(null);
  const [viewRecon, setViewRecon] = useState(null);
  const [roundSel, setRoundSel] = useState("");

  const [bagKeys, setBagKeys] = useState(["other-miss-a", "other-miss-b"]);
  const [bagBusy, setBagBusy] = useState(false);
  const [bag, setBag] = useState(null);

  const [iso, setIso] = useState(null);
  const [isoBusy, setIsoBusy] = useState(false);

  const [err, setErr] = useState("");
  const samplerRef = useRef(null);

  const refreshPolicy = useCallback(async () => {
    const p = await api.policy();
    setMode(p["并行未命合流听法"] || p.parallel_miss_mode || "合流一趟");
  }, []);

  const refreshPre = useCallback(async (k = key, project = pid) => {
    const d = await api.cache(project);
    const cells = (d.列表 || []).filter((x) => x.key_digest === k && x.state === "有效");
    setPreCells(cells);
    setPreAt(new Date().toLocaleTimeString());
    return cells;
  }, [key, pid]);

  const refreshRecon = useCallback(async (k = key, project = pid, roundId = roundSel || undefined) => {
    const st = await api.parallelState(project, k, roundId);
    setRecon(st);
    setViewRecon(st.对账);
    return st;
  }, [key, pid, roundSel]);

  useEffect(() => {
    api.projects().then((d) => setProjects(d.列表 || [])).catch(console.error);
    refreshPolicy().catch(console.error);
    refreshPre().catch(console.error);
    refreshRecon().catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid]);

  useEffect(() => () => { if (samplerRef.current) clearInterval(samplerRef.current); }, []);

  const flipMode = async (m) => {
    setModeMsg("");
    try {
      const r = await api.setPolicy({ 并行未命合流听法: m });
      setMode(r["并行未命合流听法"] || m);
      setModeMsg(`权威钉已拨为「${m}」并落库；之后新起的双发回合按此档裁决。`);
    } catch (e) { setErr(String(e)); }
  };

  const invalidateKey = async () => {
    setErr("");
    try {
      await api.invalidate({ 工程ID: pid, 键摘要: key });
      await refreshPre();
      await refreshRecon();
    } catch (e) { setErr(String(e)); }
  };

  const runDouble = async () => {
    const k = key.trim() || "twin-miss-key";
    setRunning(true); setErr(""); setResult(null); setSamples([]); setRoundSel("");
    const t0 = performance.now();
    samplerRef.current = setInterval(async () => {
      try {
        const a = await api.activeJobs(pid, k);
        setSamples((s) => [...s.slice(-60), { t: +((performance.now() - t0) / 1000).toFixed(2), n: a.进行中条数, ids: (a.列表 || []).map((j) => j.id) }]);
      } catch { /* 采样失败不打断夹具 */ }
    }, 120);
    try {
      const r = await api.doubleSend({ 工程ID: pid, 键摘要: k, 清场: clearFirst });
      setResult(r);
      setRoundSel(r.回合ID);
      setViewRecon(r.对账);
      const st = await api.parallelState(pid, k, r.回合ID);
      setRecon(st);
      await refreshPre(k);
    } catch (e) {
      setErr(String(e));
    } finally {
      if (samplerRef.current) clearInterval(samplerRef.current);
      samplerRef.current = null;
      setRunning(false);
    }
  };

  const runBag = async () => {
    const keys = bagKeys.map((s) => s.trim()).filter(Boolean);
    if (keys.length < 1) return;
    setBagBusy(true); setErr(""); setBag(null);
    try {
      setBag(await api.controlBag({ 工程ID: pid, 键列表: keys }));
    } catch (e) { setErr(String(e)); } finally { setBagBusy(false); }
  };

  const checkIsolation = async () => {
    setIsoBusy(true); setIso(null);
    try {
      const a = await api.activeJobs(2, "twin-miss-key");
      const jl = await api.jobs(2);
      const twinInB = (jl.列表 || []).filter((j) => j.target_key === "twin-miss-key");
      setIso({ active: a, twinJobs: twinInB, at: new Date().toLocaleTimeString() });
    } catch (e) { setErr(String(e)); } finally { setIsoBusy(false); }
  };

  const peakSamplesMax = samples.reduce((m, s) => Math.max(m, s.n), 0);
  const sampleIdUnion = [...new Set(samples.flatMap((s) => s.ids))];

  return (
    <div>
      <h1>双发台 · twin-miss-key 合流核账</h1>
      <p className="lead">
        先确认该键无有效格，再用一键双发在同一时刻打出两笔并行未命中；
        用编译队在途条数/任务 ID、收口后有效格数、两笔去向与台账事件序三处对完账。
        权威只有策钉页那枚「并行未命合流听法」。
      </p>

      <div className="row">
        <label>工程
          <select value={pid} onChange={(e) => setPid(Number(e.target.value))}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}（id={p.id}）</option>)}
            {projects.length === 0 && <option value={1}>构工甲（id=1）</option>}
          </select>
        </label>
        <label>目标键摘要
          <input value={key} onChange={(e) => setKey(e.target.value)} style={{ minWidth: 240 }} />
        </label>
        <button className="secondary" onClick={() => { refreshPre(); refreshRecon(); }}>刷新预检/对账</button>
        <Link className="link-btn" to="/policy">去策钉页拨钉 →</Link>
        <Link className="link-btn" to="/jobs">编译队页 →</Link>
      </div>

      {/* 权威钉状态 */}
      <div className="panel pin-status">
        <div className="pin-status-left">
          <span className="pin-kicker">当前权威钉（与策钉页同一枚，DB 持久化）</span>
          <span className={"mode-badge " + (mode === "并行双趟" ? "m-parallel" : "m-coalesce")}>{mode}</span>
          {modeMsg && <span className="save-ok">{modeMsg}</span>}
        </div>
        <div className="row" style={{ margin: 0 }}>
          {MODES.map((m) => (
            <button key={m} className={"secondary mode-quick" + (mode === m ? " mode-quick-on " + (m === "并行双趟" ? "mq-par" : "mq-coal") : "")}
              onClick={() => flipMode(m)}>{m}</button>
          ))}
        </div>
      </div>

      {/* 预检 */}
      <div className="panel">
        <div className="panel-title-row">
          <h2 className="section-h" style={{ margin: 0 }}>① 起点预检：{key} 的有效格</h2>
          <div className="row" style={{ margin: 0 }}>
            <button className="secondary" onClick={() => refreshPre()}>重新预检</button>
            <button className="secondary" onClick={invalidateKey}>作废该键全部有效格</button>
          </div>
        </div>
        {preCells === null ? <div className="empty-line">读取中…</div> : preCells.length === 0 ? (
          <div className="precheck-ok">✓ 没有有效格 —— 双发将走真未命中路径（预检时间 {preAt}）</div>
        ) : (
          <div className="precheck-bad">
            当前有 <strong>{preCells.length}</strong> 枚有效格（预检时间 {preAt}）；
            若要验证“无有效格起点”，请先作废或勾选双发清场：
            <div className="cell-chip-row">
              {preCells.map((c) => (
                <span className="cell-chip" key={c.id}>格#{c.id} <code>{c.artifact_fp}</code> · 回合 {c.round_id || "—"} · 命中{c.hits}</span>
              ))}
            </div>
          </div>
        )}
        <label className="check-label" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={clearFirst} onChange={(e) => setClearFirst(e.target.checked)} />
          本次双发前由夹具先作废该键有效格（清场，保证同构起点）
        </label>
      </div>

      {/* 双发 */}
      <div className="panel fixture-panel">
        <h2 className="section-h">② 一键双发：两笔同刻并行未命中（Barrier 同刻放行）</h2>
        <div className="row">
          <button onClick={runDouble} disabled={running} style={{ fontSize: 17, padding: "12px 22px" }}>
            {running ? "双发在途…" : "⚡ 对 " + key + " 打出两笔并行未命中"}
          </button>
          {running && <span className="live-pill live-on"><span className="live-dot" /> 采样中：峰值已见 {peakSamplesMax} 条 / 任务 {JSON.stringify(sampleIdUnion)}</span>}
        </div>
        {samples.length > 0 && (
          <div className="sample-strip">
            <span className="muted">在途采样（每120ms，条数序列）：</span>
            {samples.map((s, i) => <span key={i} className={"sample-dot " + (s.n >= 2 ? "sd-hot" : s.n === 1 ? "sd-one" : "")} title={`t=${s.t}s ids=${JSON.stringify(s.ids)}`}>{s.n}</span>)}
          </div>
        )}
        {err && <div className="msg msg-err">{err}</div>}
        {result && (
          <div className="double-result">
            <div className="row meta-row">
              <span className="meta-chip">听法 <strong>{result.听法}</strong></span>
              <span className="meta-chip">回合 <code>{result.回合ID}</code></span>
              <span className="meta-chip">重叠在途 <strong className={result.重叠在途 ? "ok-text" : "err-text"}>{String(result.重叠在途)}</strong></span>
              <span className="meta-chip">进入序 {JSON.stringify(result.进入序)}</span>
              <span className="meta-chip">收口序 {JSON.stringify(result.收口序)}</span>
              <span className="meta-chip">夹具峰值 <strong>{result.在途峰值.进行中条数}</strong> 条 / {JSON.stringify(result.在途峰值.任务ID)} / 采样{result.在途峰值.采样次数}</span>
            </div>
            <div className="pen-grid">
              {result.两笔.map((p, i) => <PenCard key={i} p={p} />)}
            </div>
          </div>
        )}
      </div>

      {/* 对账 */}
      <div className="panel">
        <div className="panel-title-row">
          <h2 className="section-h" style={{ margin: 0 }}>③ 三处对账：在途条数 · 落格次数 · 两笔去向（含台账时间序）</h2>
          <div className="row" style={{ margin: 0 }}>
            <select value={roundSel} onChange={async (e) => { setRoundSel(e.target.value); await refreshRecon(key, pid, e.target.value || undefined); }}>
              <option value="">最新回合</option>
              {(recon?.对账?.合流轮次 || []).slice().reverse().map((c) => (
                <option key={c.回合ID + c.coordID} value={c.回合ID}>{c.回合ID}（coord#{c.coordID}·{c.状态}）</option>
              ))}
            </select>
            <button className="secondary" onClick={() => refreshRecon()}>刷新对账</button>
          </div>
        </div>

        {recon && (
          <>
            <div className="kpi">
              <div className="cell"><div className="n">{recon.进行中条数}</div><div className="l">当前在途条数（实时）</div></div>
              <div className="cell"><div className="n">{viewRecon?.有效格数 ?? "—"}</div><div className="l">该键当前有效格数</div></div>
              <div className="cell"><div className="n">{viewRecon?.本轮落格次数 ?? "—"}</div><div className="l">本回合落格次数</div></div>
              <div className="cell"><div className="n">{viewRecon?.本轮成功趟?.length ?? "—"}</div><div className="l">本回合成功趟（有指纹）</div></div>
              <div className="cell"><div className="n">{viewRecon?.本轮合并笔?.length ?? "—"}</div><div className="l">本回合合并笔</div></div>
            </div>

            <h3 className="sub-h">有效格与指纹配对</h3>
            {(viewRecon?.有效格 || []).length === 0 ? <div className="empty-line">无有效格。</div> : (
              <table>
                <thead><tr><th>格ID</th><th>指纹</th><th>KB</th><th>命中</th><th>回合</th><th>时间</th></tr></thead>
                <tbody>{viewRecon.有效格.map((c) => (
                  <tr key={c.缓存格ID}><td>#{c.缓存格ID}</td><td><code className="fp">{c.指纹}</code></td><td>{c.KB}</td><td>{c.命中}</td><td><code className="round-id">{c.回合ID}</code></td><td className="muted nowrap">{c.时间}</td></tr>
                ))}</tbody>
              </table>
            )}

            <h3 className="sub-h">本回合任务行（两笔去向）</h3>
            <table>
              <thead><tr><th>任务</th><th>角色</th><th>态</th><th>笔序</th><th>去向</th><th>指纹</th><th>父任务</th></tr></thead>
              <tbody>{(viewRecon?.本轮任务 || []).map((j) => (
                <tr key={j.任务ID} className={j.target_key === key ? "row-twin" : ""}>
                  <td><strong>#{j.任务ID}</strong></td>
                  <td>{j.角色 || "—"}</td>
                  <td><Badge state={j.态} /></td>
                  <td>{j.笔序 ?? "—"}</td>
                  <td className="disposition-cell">{j.去向 || <span className="muted">—</span>}</td>
                  <td><code className="fp">{j.指纹 || "—"}</code></td>
                  <td>{j.父任务ID ? `#${j.父任务ID}` : "—"}</td>
                </tr>
              ))}</tbody>
            </table>

            <h3 className="sub-h">台账事件（按 ID/时间升序，两笔事件分开）</h3>
            <div className="timeline">
              {(viewRecon?.台账事件 || []).length === 0 ? <div className="empty-line">本回合暂无台账事件。</div> :
                viewRecon.台账事件.map((e) => (
                  <div key={e.事件ID} className={"tl-item tl-" + e.种类}>
                    <span className="tl-id">#{e.事件ID}</span>
                    <span className="tl-kind">{e.种类}</span>
                    <span className="tl-detail">{e.详情}</span>
                    <span className="tl-time">{e.时间}</span>
                  </div>
                ))}
            </div>
          </>
        )}
      </div>

      {/* 对照袋 */}
      <div className="panel">
        <h2 className="section-h">④ 对照袋：other-miss-a / other-miss-b 不同键同发（两档都不得全局禁并行）</h2>
        <div className="row">
          {bagKeys.map((k, i) => (
            <label key={i}>对照键 {i + 1}
              <input value={k} onChange={(e) => setBagKeys(bagKeys.map((x, j) => (j === i ? e.target.value : x)))} />
            </label>
          ))}
          <button onClick={runBag} disabled={bagBusy}>{bagBusy ? "对照袋在途…" : "运行对照袋"}</button>
        </div>
        {bag && (
          <>
            <div className="row meta-row">
              <span className="meta-chip">听法 {bag.听法}</span>
              <span className="meta-chip">多键同时在途 <strong className={bag.多键同时在途 ? "ok-text" : "err-text"}>{String(bag.多键同时在途)}</strong></span>
              <span className="meta-chip">峰值条数 {bag.在途峰值.进行中条数} / {JSON.stringify(bag.在途峰值.任务ID)}</span>
            </div>
            <div className="bag-grid">
              {bag.对照.map((item) => (
                <div className="pen-card pen-ok" key={item.键摘要}>
                  <div className="pen-head"><span className="pen-id">{item.键摘要}</span><Badge state={item.回执.态} /></div>
                  <div className="pen-role">{item.回执.角色} · 任务 #{item.任务ID}</div>
                  <div className="pen-row"><span>有效格</span><code>{item.有效格数} 枚（本轮落格 {item.本轮落格次数}）</code></div>
                  <div className="pen-row"><span>格/指纹</span><code>#{item.回执.缓存格ID} · {item.指纹}</code></div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* 工程隔离核查 */}
      <div className="panel iso-panel">
        <h2 className="section-h">⑤ 工程隔离核查：构工乙（id=2）不共享构工甲的在途集合</h2>
        <div className="row">
          <button className="secondary" onClick={checkIsolation} disabled={isoBusy}>{isoBusy ? "核查中…" : "抄录乙工程 twin-miss-key 在途/任务行"}</button>
          <span className="muted">建议在甲双发飞行期间点击本核查；验收脚本会在甲在途窗口内每 120ms 轮询乙。</span>
        </div>
        {iso && (
          <div className={"iso-result " + (iso.active.进行中条数 === 0 && iso.twinJobs.length === 0 ? "iso-ok" : "iso-bad")}>
            {iso.at} ｜ 乙工程 twin 在途条数：<strong>{iso.active.进行中条数}</strong>
            （{iso.active.列表.map((j) => `#${j.id}:${j.state}`).join(", ") || "无"}）；
            乙编译队 twin-miss-key 任务行：<strong>{iso.twinJobs.length}</strong> 条
            （{iso.twinJobs.map((j) => `#${j.id}(${j.state})`).join(", ") || "无"}）。
            {iso.active.进行中条数 === 0 && iso.twinJobs.every((j) => j.state === "完成" || j.state === "已合并" || j.state === "已中断退回")
              ? " ✓ 乙不共享甲的在途集合。" : "（乙存在 twin 行，可能是乙自己的历史回合，请对照工程筛选。）"}
          </div>
        )}
      </div>
    </div>
  );
}

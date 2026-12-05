import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api";

const STATE_CLASS = { 有效: "b-ok", 作废: "b-mute", 驱逐: "b-dead" };

export default function Cache() {
  const [projects, setProjects] = useState([]);
  const [pid, setPid] = useState(1);
  const [list, setList] = useState([]);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      setList((await api.cache(pid)).列表 || []);
      setErr("");
    } catch (e) { setErr(String(e)); }
  }, [pid]);

  useEffect(() => {
    api.projects().then((d) => setProjects(d.列表 || [])).catch(console.error);
  }, []);
  useEffect(() => { load(); }, [load]);

  const validCount = list.filter((x) => x.state === "有效").length;

  return (
    <div>
      <h1>缓存格</h1>
      <p className="lead">有效 / 作废 / 驱逐条目与占用；twin-miss-key 的格与指纹配对、回合归属在此逐行可核。</p>
      <div className="row">
        <label>工程
          <select value={pid} onChange={(e) => setPid(Number(e.target.value))}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}（id={p.id}）</option>)}
            {projects.length === 0 && <option value={1}>构工甲（id=1）</option>}
          </select>
        </label>
        <button className="secondary" onClick={load}>刷新</button>
        <span className="meta-chip">有效格 <strong>{validCount}</strong> / 总行 {list.length}</span>
      </div>
      {err && <div className="msg msg-err">{err}</div>}
      <div className="panel" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>ID</th><th>键摘要</th><th>产物指纹</th><th>回合</th><th>KB</th><th>命中次数</th><th>态</th><th>写入时间</th></tr></thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.id} className={x.key_digest === "twin-miss-key" ? "row-twin" : ""}>
                <td>#{x.id}</td>
                <td><code>{x.key_digest}</code></td>
                <td><code className="fp">{x.artifact_fp}</code></td>
                <td><code className="round-id">{x.round_id || "种子/—"}</code></td>
                <td>{x.size_kb}</td>
                <td>{x.hits}</td>
                <td><span className={"badge " + (STATE_CLASS[x.state] || "b-mute")}>{x.state}</span></td>
                <td className="muted nowrap">{x.at}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

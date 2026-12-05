import React, { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";

const KIND_CLASS = {
  未命入径: "tl-未命入径",
  编译落格: "tl-编译落格",
  合流合并: "tl-合流合并",
  合流取消: "tl-合流取消",
  编译失败: "tl-编译失败",
  命中判: "tl-命中判",
  作废: "tl-作废",
  策钉: "tl-策钉",
  种子: "tl-种子",
};

export default function Ledger() {
  const [projects, setProjects] = useState([]);
  const [pid, setPid] = useState(1);
  const [list, setList] = useState([]);
  const [kindFilter, setKindFilter] = useState("全部");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      setList((await api.events(pid)).列表 || []);
      setErr("");
    } catch (e) { setErr(String(e)); }
  }, [pid]);

  useEffect(() => {
    api.projects().then((d) => setProjects(d.列表 || [])).catch(console.error);
  }, []);
  useEffect(() => { load(); }, [load]);

  const kinds = useMemo(() => ["全部", ...Array.from(new Set(list.map((x) => x.kind)))], [list]);
  const shown = kindFilter === "全部" ? list : list.filter((x) => x.kind === kindFilter);

  return (
    <div>
      <h1>台账读</h1>
      <p className="lead">
        变更、命中、作废、策钉与并行未命回合事件。带回合 ID 的事件按 ID 倒序抄录；
        双发回合内的「未命入径 ×2 → 编译落格 ×N → 合流合并」在双发台按升序时间线核对。
      </p>
      <div className="row">
        <label>工程
          <select value={pid} onChange={(e) => setPid(Number(e.target.value))}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}（id={p.id}）</option>)}
            {projects.length === 0 && <option value={1}>构工甲（id=1）</option>}
          </select>
        </label>
        <label>种类筛选
          <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
            {kinds.map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        <button className="secondary" onClick={load}>刷新</button>
        <span className="meta-chip">显示 {shown.length} / {list.length} 条（接口最近50条）</span>
      </div>
      {err && <div className="msg msg-err">{err}</div>}
      <div className="panel" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>ID</th><th>种类</th><th>回合</th><th>详情</th><th>时间</th></tr></thead>
          <tbody>
            {shown.map((x) => (
              <tr key={x.id} className={x.round_id ? "row-round" : ""}>
                <td>#{x.id}</td>
                <td><span className={"kind-chip " + (KIND_CLASS[x.kind] || "")}>{x.kind}</span></td>
                <td><code className="round-id">{x.round_id || "—"}</code></td>
                <td className="detail-cell">{x.detail}</td>
                <td className="muted nowrap">{x.at}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

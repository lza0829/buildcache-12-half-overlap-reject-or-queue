const BASE = "/api";

async function req(path, opts = {}) {
  const r = await fetch(BASE + path, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

function qs(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? "?" + s : "";
}

export const api = {
  health: () => req("/健康"),
  overview: (id = 1) => req("/总览" + qs({ 工程ID: id })),
  projects: () => req("/工程册"),
  modules: (id = 1) => req("/模块" + qs({ 工程ID: id })),
  changes: (id = 1) => req("/变更加" + qs({ 工程ID: id })),
  addChange: (body) => req("/变更加", { method: "POST", body: JSON.stringify(body) }),
  jobs: (id = 1) => req("/编译队" + qs({ 工程ID: id })),
  // 编译队在途行（进行中 + 合并等待），可按目标键过滤
  activeJobs: (id = 1, key) => req("/编译队/进行中" + qs({ 工程ID: id, 键摘要: key })),
  // twin-miss-key 单键全账：实时在途 + 有效格 + 本轮任务/成功趟/合并笔 + 台账事件序
  parallelState: (id = 1, key = "twin-miss-key", roundId) =>
    req("/并行未命/态" + qs({ 工程ID: id, 键摘要: key, 回合ID: roundId })),
  // 产品夹具：同一时刻对同键打出两笔并行未命中（Barrier 同刻放行 + 重叠采样证明）
  doubleSend: (body) => req("/双发未命", { method: "POST", body: JSON.stringify(body) }),
  // 对照袋：不同键各发一笔，证明两档都不做全局并行禁令
  controlBag: (body) => req("/对照袋", { method: "POST", body: JSON.stringify(body) }),
  cache: (id = 1) => req("/缓存格" + qs({ 工程ID: id })),
  arts: (id = 1) => req("/产物纹" + qs({ 工程ID: id })),
  policy: () => req("/策钉页"),
  setPolicy: (body) => req("/策钉页", { method: "POST", body: JSON.stringify(body) }),
  hit: (body) => req("/命中判", { method: "POST", body: JSON.stringify(body) }),
  invalidate: (body) => req("/作废手", { method: "POST", body: JSON.stringify(body) }),
  half: (id = 1) => req("/半编途" + qs({ 工程ID: id })),
  halfStart: (body) => req("/半编途/起", { method: "POST", body: JSON.stringify(body) }),
  halfFinish: (body) => req("/半编途/收", { method: "POST", body: JSON.stringify(body) }),
  events: (id = 1) => req("/台账读" + qs({ 工程ID: id })),
  verify: (id = 1) => req("/对照屏" + qs({ 工程ID: id })),
  setVerify: (body) => req("/对照屏", { method: "POST", body: JSON.stringify(body) }),
  fp: (body) => req("/指纹核", { method: "POST", body: JSON.stringify(body) }),
};

export const MODES = ["合流一趟", "并行双趟"];

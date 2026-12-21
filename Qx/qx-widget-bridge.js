// Quantumult X 小组件桥接脚本（配合 Scriptable 小组件 QX-Widget 使用）
// QX 重写拦截 http://qx.lan/api，脚本通过 $configuration 读写运行模式与策略组状态，
// 结果以 JSON 返回给小组件。不访问任何外部地址。
// 接口：
//   ?action=status                          -> {ok, running_mode, policies, version}
//   ?action=set_mode&mode=filter|all_proxy|all_direct
//   ?action=set_policy&policy=组名&node=候选名
const url = new URL($request.url);
const action = url.searchParams.get("action") || "status";
const mode = url.searchParams.get("mode") || "";
const policy = url.searchParams.get("policy") || "";
const node = url.searchParams.get("node") || "";

function sendMsg(act, content) {
  return new Promise((resolve) => {
    const msg = content !== undefined ? { action: act, content } : { action: act };
    $configuration.sendMessage(msg).then(
      (res) => resolve(res && res.ret ? res.ret : res),
      () => resolve(null)
    );
  });
}

(async () => {
  if (action === "set_mode" && ["filter", "all_proxy", "all_direct"].includes(mode)) {
    await sendMsg("set_running_mode", { running_mode: mode });
  } else if (action === "set_policy" && policy && node) {
    const dict = {};
    dict[policy] = node;
    await sendMsg("set_policy_state", dict);
  }
  const modeRet = await sendMsg("get_running_mode");
  const stateRet = await sendMsg("get_policy_state");
  const trafficRet = await sendMsg("get_traffic_statistics");
  const envInfo = typeof $environment !== "undefined" ? $environment : null;

  // 累计流量：递归汇总所有 tx_transfer / rx_transfer（兼容数组/字典两种返回结构）
  let tx = 0, rx = 0, txRate = 0, rxRate = 0;
  (function walk(o) {
    if (!o || typeof o !== "object") return;
    if (typeof o.tx_transfer === "number") tx += o.tx_transfer;
    if (typeof o.rx_transfer === "number") rx += o.rx_transfer;
    if (typeof o.tx_current_rate === "number") txRate += o.tx_current_rate;
    if (typeof o.rx_current_rate === "number") rxRate += o.rx_current_rate;
    for (const v of Object.values(o)) walk(v);
  })(trafficRet);

  // 内存：脚本 API 未公开文档，依次尝试候选 action，并扫描 $environment
  let memory = null;
  function findMemory(o, depth) {
    if (!o || typeof o !== "object" || depth > 4 || memory !== null) return;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "number" && /footprint|memory/i.test(k) && v > 100000) {
        memory = v;
        return;
      }
      findMemory(v, depth + 1);
    }
  }
  findMemory(envInfo, 0);
  if (memory === null) {
    for (const act of ["get_memory_statistics", "get_memory_info", "get_memory", "get_system_info"]) {
      const r = await sendMsg(act);
      findMemory(r, 0);
      if (memory !== null) break;
    }
  }

  // 出口 IP（走兜底策略），10 分钟缓存，避免每次刷新都发请求
  let exitIp = null, exitGeo = null;
  try {
    const cached = JSON.parse($prefs.valueForKey("qx-widget-exit-ip") || "null");
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
      exitIp = cached.ip;
      exitGeo = cached.geo;
    } else {
      const resp = await Promise.race([
        $task.fetch({ url: "http://ip-api.com/json?fields=query,country,city", opts: { policy: "兜底策略" } }),
        new Promise((resolve) => setTimeout(() => resolve(null), 3000))
      ]);
      if (resp && resp.body) {
        const obj = JSON.parse(resp.body);
        exitIp = obj.query || null;
        exitGeo = [obj.country, obj.city].filter(Boolean).join(" ") || null;
        if (exitIp) $prefs.setValueForKey(JSON.stringify({ at: Date.now(), ip: exitIp, geo: exitGeo }), "qx-widget-exit-ip");
      }
      if (!exitIp && cached) { exitIp = cached.ip; exitGeo = cached.geo; }
    }
  } catch (e) {}

  $done({
    status: "HTTP/1.1 200 OK",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      ok: true,
      running_mode: (modeRet && modeRet.running_mode) || "filter",
      policies: stateRet || {},
      traffic: { tx, rx, tx_rate: txRate, rx_rate: rxRate },
      memory_bytes: memory,
      exit_ip: exitIp,
      exit_geo: exitGeo,
      version: envInfo && envInfo.version ? String(envInfo.version) : ""
    })
  });
})();

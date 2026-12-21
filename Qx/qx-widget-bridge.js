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
  const envInfo = typeof $environment !== "undefined" ? $environment : null;

  $done({
    status: "HTTP/1.1 200 OK",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      ok: true,
      running_mode: (modeRet && modeRet.running_mode) || "filter",
      policies: stateRet || {},
      version: envInfo && envInfo.version ? String(envInfo.version) : ""
    })
  });
})();

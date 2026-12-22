// QX 网络雷达 — Scriptable 中号小组件（精简版）
// 数据：QX MCP（流量/内存/活跃连接/延迟，token 读钥匙串 qx-mcp-token，与 QX-Widget 共用）
//       IPPure + ip-api（出口 IP/纯净度/地区，走 QX 的 IP检测 策略组）
//       流媒体/AI 解锁检测（请求走 QX 分流，20 分钟缓存）
// 用法：Scriptable 新建脚本 QX-Radar 粘贴本文件，桌面添加中号小组件选它。

const SCRIPT_NAME = "QX-Radar";
const MCP_URLS = ["http://127.0.0.1:9979/mcp", "http://192.168.3.16:9979/mcp", "http://100.119.203.112:9979/mcp"];
const UNLOCK_CACHE_KEY = "qx-radar-unlock-v1";
const EXIT_CACHE_KEY = "qx-radar-exit-v1";
const EXIT_TTL = 10 * 60 * 1000; // 出口 10 分钟内不重复查 IPPure，避免触发限流
const UNLOCK_TTL = 20 * 60 * 1000;

const C = {
  bg1: new Color("#17171d"), bg2: new Color("#101014"),
  card: new Color("#22222b"), text: new Color("#f2f2f7"),
  dim: new Color("#9a9aa5"), green: new Color("#30d158"),
  orange: new Color("#ff9f0a"), red: new Color("#ff453a"),
  blue: new Color("#0a84ff"), purple: new Color("#bf5af2"),
};

const SERVICES = [
  { name: "Netflix", group: "media", url: "https://www.netflix.com/" },
  { name: "Disney+", group: "media", url: "https://www.disneyplus.com/" },
  { name: "Spotify", group: "media", url: "https://open.spotify.com/" },
  { name: "TikTok", group: "media", url: "https://www.tiktok.com/" },
  { name: "YouTube", group: "media", url: "https://www.youtube.com/" },
  { name: "Prime", group: "media", url: "https://www.primevideo.com/" },
  { name: "ChatGPT", group: "ai", url: "https://api.openai.com/v1/models" },
  { name: "Claude", group: "ai", url: "https://claude.ai/" },
  { name: "Gemini", group: "ai", url: "https://gemini.google.com/" },
  { name: "DeepSeek", group: "ai", url: "https://chat.deepseek.com/" },
  { name: "Grok", group: "ai", url: "https://grok.com/" },
  { name: "Perplexity", group: "ai", url: "https://www.perplexity.ai/" },
];

function mcpToken() {
  return Keychain.contains("qx-mcp-token") ? Keychain.get("qx-mcp-token") : "";
}

async function mcpCall(name, args) {
  const token = mcpToken();
  if (!token) return null;
  for (const url of MCP_URLS) {
    try {
      const req = new Request(url);
      req.method = "POST";
      req.headers = {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
      };
      req.body = JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name, arguments: args || {} },
      });
      req.timeoutInterval = 6;
      const raw = await req.loadString();
      const jsonText = raw.includes("data:")
        ? raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("")
        : raw;
      const res = JSON.parse(jsonText);
      const text = res && res.result && res.result.content && res.result.content[0]
        ? res.result.content[0].text : null;
      if (text) return JSON.parse(text);
    } catch (e) { /* 试下一个地址 */ }
  }
  return null;
}

async function fetchJSON(url, timeout) {
  const req = new Request(url);
  req.timeoutInterval = timeout || 8;
  req.headers = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15" };
  return await req.loadJSON();
}

function fmtBytes(n) {
  if (typeof n !== "number") return "—";
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + " GB";
  if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
  if (n >= 1024) return (n / 1024).toFixed(0) + " KB";
  return n + " B";
}

async function loadExit() {
  const cached = cachedExit();
  if (cached && Date.now() - cached.at < EXIT_TTL) return cached.data;
  const info = await fetchJSON("https://my.ippure.com/v1/info");
  let location = "", asn = "";
  try {
    const geo = await fetchJSON(
      "http://ip-api.com/json/" + encodeURIComponent(info.ip) +
      "?lang=zh-CN&fields=status,country,regionName,city,as"
    );
    if (geo && geo.status === "success") {
      location = [geo.country, geo.regionName || geo.city].filter(Boolean).join(" ");
      asn = geo.as || "";
    }
  } catch (e) {}
  if (!location) location = [info.country, info.region].filter(Boolean).join(" ");
  const data = {
    ip: info.ip || "—",
    location: location || "—",
    asn,
    fraud: typeof info.fraudScore === "number" ? info.fraudScore : null,
    residential: typeof info.isResidential === "boolean" ? info.isResidential : null,
  };
  try { Keychain.set(EXIT_CACHE_KEY, JSON.stringify({ at: Date.now(), data })); } catch (e) {}
  return data;
}

function cachedExit() {
  try {
    if (Keychain.contains(EXIT_CACHE_KEY)) return JSON.parse(Keychain.get(EXIT_CACHE_KEY));
  } catch (e) {}
  return null;
}

async function checkService(svc) {
  try {
    const req = new Request(svc.url);
    req.method = "GET";
    req.timeoutInterval = 6;
    req.headers = { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15" };
    await req.loadString();
    const status = req.response ? req.response.statusCode : 0;
    return status > 0 && status !== 403 && status !== 451;
  } catch (e) {
    return false;
  }
}

async function loadUnlock() {
  try {
    if (Keychain.contains(UNLOCK_CACHE_KEY)) {
      const cached = JSON.parse(Keychain.get(UNLOCK_CACHE_KEY));
      if (Date.now() - cached.at < UNLOCK_TTL) return cached.results;
    }
  } catch (e) {}
  const results = {};
  await Promise.all(SERVICES.map(async (svc) => {
    results[svc.name] = await checkService(svc);
  }));
  try { Keychain.set(UNLOCK_CACHE_KEY, JSON.stringify({ at: Date.now(), results })); } catch (e) {}
  return results;
}

function txt(stack, s, size, color, bold) {
  const t = stack.addText(s);
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.7;
  return t;
}

function card(parent) {
  const s = parent.addStack();
  s.layoutVertically();
  s.backgroundColor = C.card;
  s.cornerRadius = 12;
  s.setPadding(5, 8, 5, 8);
  return s;
}

async function buildWidget() {
  const [overview, traffic, conns, policies, exit, unlock, ts] = await Promise.all([
    mcpCall("get_overview"),
    mcpCall("get_traffic", { limit: 200 }),
    mcpCall("list_active_connections", { limit: 200 }),
    mcpCall("list_policies", { limit: 200 }),
    loadExit().catch(() => { const c = cachedExit(); return c ? c.data : null; }),
    loadUnlock().catch(() => ({})),
    mcpCall("tailscale_status", { limit: 50 }),
  ]);

  // IP检测 当前落点节点 -> 测延迟
  let leaf = null, via = "";
  const groupRows = [];
  try {
    const all = policies.policies || [];
    const ipCheck = all.find((x) => x.name === "IP检测");
    if (ipCheck && ipCheck.route && ipCheck.route.length > 1) {
      leaf = ipCheck.route[ipCheck.route.length - 1];
      via = ipCheck.route[1];
    }
    for (const gname of ["谷歌服务", "交易所", "人工智能", "兜底策略"]) {
      const g = all.find((x) => x.name === gname);
      if (g && g.route && g.route.length > 1) {
        groupRows.push([gname, g.route[1].replace(/\|高速.*$/, "")]);
      }
    }
  } catch (e) {}
  let latency = null;
  if (leaf && leaf !== "direct") {
    const r = await mcpCall("test_latency", { servers: [leaf] });
    try {
      const row = (r.results || r.servers || [])[0];
      if (row && typeof row.total_milliseconds === "number") latency = Math.round(row.total_milliseconds);
    } catch (e) {}
  }

  let tx = 0, rx = 0;
  try {
    for (const row of traffic.traffic || traffic.rows || []) {
      tx += row.tx_transfer || 0;
      rx += row.rx_transfer || 0;
    }
  } catch (e) {}
  const activeCount = conns && Array.isArray(conns.connections) ? conns.connections.length : null;
  const memMB = overview && overview.memory
    ? (overview.memory.footprint_bytes / 1048576).toFixed(1) + " MB" : "—";
  const mode = overview && overview.tunnel
    ? ({ rules: "规则模式", all_proxy: "全局代理", all_direct: "全局直连" }[overview.tunnel.outbound_mode] || overview.tunnel.outbound_mode)
    : "QX";

  const w = new ListWidget();
  const grad = new LinearGradient();
  grad.colors = [C.bg1, C.bg2];
  grad.locations = [0, 1];
  w.backgroundGradient = grad;
  w.setPadding(12, 14, 12, 14);
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  // 头部
  const head = w.addStack();
  head.layoutHorizontally();
  head.centerAlignContent();
  txt(head, "QX 网络雷达", 14, C.text, true);
  head.addSpacer();
  const pill = head.addStack();
  pill.backgroundColor = C.blue;
  pill.cornerRadius = 8;
  pill.setPadding(2, 8, 2, 8);
  txt(pill, mode, 10, new Color("#ffffff"), true);
  head.addSpacer(6);
  if (typeof head.addRefreshButton === "function") {
    head.addRefreshButton("↻");
  } else {
    w.url = "scriptable:///run?scriptName=" + encodeURIComponent(SCRIPT_NAME) + "&refresh=1";
    txt(head, "↻", 14, C.dim);
  }

  w.addSpacer(5);

  // 统计条
  const strip = card(w);
  const stripRow = strip.addStack();
  stripRow.layoutHorizontally();
  const stats = [
    ["↓ 累计下载", fmtBytes(rx), C.green],
    ["↑ 累计上传", fmtBytes(tx), C.orange],
    ["活跃连接", activeCount === null ? "—" : String(activeCount), C.blue],
    ["内存", memMB, C.purple],
  ];
  stats.forEach(([label, value, color], i) => {
    if (i > 0) stripRow.addSpacer();
    const col = stripRow.addStack();
    col.layoutVertically();
    txt(col, label, 9, C.dim);
    txt(col, value, 13, C.text, true);
  });

  w.addSpacer(5);

  // 出口 + 策略组 + 延迟
  const mid = w.addStack();
  mid.layoutHorizontally();

  const exitCard = card(mid);
  const exitRow = exitCard.addStack();
  exitRow.layoutHorizontally();
  exitRow.centerAlignContent();
  const exitLeft = exitRow.addStack();
  exitLeft.layoutVertically();
  txt(exitLeft, "出口 · IP检测", 10, C.blue, true);
  exitLeft.addSpacer(3);
  txt(exitLeft, exit ? exit.location : "查询失败", 13, C.text, true);
  exitLeft.addSpacer(2);
  txt(exitLeft, exit ? exit.ip : "—", 10, C.dim);
  txt(exitLeft, exit
    ? `${exit.residential === null ? "属性未知" : exit.residential ? "家庭宽带" : "非家庭宽带"}${exit.asn ? " · " + exit.asn.split(" ")[0] : ""}`
    : "点 ↻ 重试", 9, C.dim);
  if (exit && exit.fraud !== null) {
    const purity = 100 - exit.fraud;
    const purityColor = purity >= 85 ? C.green : purity >= 60 ? C.orange : C.red;
    exitRow.addSpacer(6);
    const exitRight = exitRow.addStack();
    exitRight.layoutVertically();
    exitRight.centerAlignContent();
    exitRight.addSpacer();
    txt(exitRight, String(purity), 20, purityColor, true);
    txt(exitRight, "纯净度", 8, C.dim);
    exitRight.addSpacer();
  }

  mid.addSpacer(6);

  const groupCard = card(mid);
  txt(groupCard, "策略组", 10, C.orange, true);
  groupCard.addSpacer(3);
  if (groupRows.length) {
    groupRows.forEach(([gname, sel], i) => {
      if (i > 0) groupCard.addSpacer(2);
      const r = groupCard.addStack();
      r.layoutHorizontally();
      txt(r, gname, 9, C.dim);
      r.addSpacer(4);
      txt(r, sel, 9, C.text, true);
    });
  } else {
    txt(groupCard, "—", 11, C.dim);
  }

  mid.addSpacer(6);

  const latCard = card(mid);
  txt(latCard, `延迟 · ${via || "—"}`, 10, C.purple, true);
  latCard.addSpacer(3);
  txt(latCard, latency === null ? "— ms" : `${latency} ms`, 15,
    latency === null ? C.dim : latency < 150 ? C.green : latency < 300 ? C.orange : C.red, true);
  latCard.addSpacer(2);
  txt(latCard, leaf ? leaf.replace(/^US-/, "").replace(/-IPPure\d+$/, "") : "—", 11, C.dim);
  txt(latCard, "test_latency 实测", 9, C.dim);

  mid.addSpacer(6);

  const tsCard = card(mid);
  txt(tsCard, "回环", 10, C.green, true);
  tsCard.addSpacer(3);
  let nas = null, onlineCount = 0, hasRoute = false;
  try {
    for (const peer of ts.peers || []) {
      if (peer.online) onlineCount++;
      if ((peer.routes || []).includes("10.7.0.1/32")) { nas = peer; hasRoute = true; }
    }
  } catch (e) {}
  if (nas) {
    const connText = nas.connection === "direct" ? "NAS 直连"
      : nas.connection === "peer_relay" ? "NAS Peer Relay" : "NAS DERP";
    txt(tsCard, connText, 13, nas.connection === "direct" ? C.green : C.orange, true);
    tsCard.addSpacer(2);
    txt(tsCard, typeof nas.latency === "number" ? `${nas.latency.toFixed(1)} ms` : "— ms", 11, C.dim);
    txt(tsCard, `10.7.0.1 ${hasRoute ? "✓" : "✗"} · 在线 ${onlineCount}`, 9, C.dim);
  } else {
    txt(tsCard, "未连接", 13, C.red, true);
    tsCard.addSpacer(2);
    txt(tsCard, "—", 11, C.dim);
    txt(tsCard, "检查 Tailscale", 9, C.dim);
  }

  w.addSpacer(5);

  // 解锁概览
  const unlockCard = card(w);
  const groups = [["流媒体", "media"], ["AI 服务", "ai"]];
  groups.forEach(([label, key], gi) => {
    if (gi > 0) unlockCard.addSpacer(4);
    const row = unlockCard.addStack();
    row.layoutHorizontally();
    row.centerAlignContent();
    const svcs = SERVICES.filter((s) => s.group === key);
    const okCount = svcs.filter((s) => unlock[s.name]).length;
    txt(row, label, 10, C.text, true);
    row.addSpacer(5);
    txt(row, `${okCount}/${svcs.length}`, 10, okCount === svcs.length ? C.green : C.orange, true);
    row.addSpacer();
    svcs.forEach((svc, i) => {
      if (i > 0) row.addSpacer(5);
      const dot = row.addStack();
      dot.backgroundColor = unlock[svc.name] ? C.green : C.red;
      dot.cornerRadius = 3;
      dot.size = new Size(6, 6);
      row.addSpacer(2);
      txt(row, svc.name.replace("Perplexity", "Pplx"), 8, C.dim);
    });
  });

  return w;
}

const widget = await buildWidget();
const isTapRefresh = args.queryParameters && args.queryParameters.refresh === "1";
if (config.runsInWidget || isTapRefresh) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();

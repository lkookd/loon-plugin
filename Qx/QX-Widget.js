// Quantumult X 桌面小组件（Scriptable 版）
// 前置：QX 重写引用 qx-widget.snippet 并开启重写总开关，QX VPN 处于开启状态。
// 显示常用策略组当前选择；点顶部按钮切换运行模式（分流/全局/直连）；
// 点带候选列表的策略组格子，循环切换到下一个候选（iOS 17+ 交互小组件）。
// 想改显示的组：改 GROUPS；想改可切换的候选：改 CANDIDATES（候选名必须和 QX 策略组里的成员名完全一致）。

const API = "http://qx.lan/api";
// QX 内存走 QX 自带 MCP（脚本 API 拿不到内存）：把 QX 设置里 MCP 的 Bearer token 填到引号里，
// 只填在手机 Scriptable 的本地副本，不要提交到仓库。留空则不显示内存。
const MCP_TOKEN_INPUT = "";
if (MCP_TOKEN_INPUT) Keychain.set("qx-mcp-token", MCP_TOKEN_INPUT);
const MCP_TOKEN = MCP_TOKEN_INPUT || (Keychain.contains("qx-mcp-token") ? Keychain.get("qx-mcp-token") : "");
const MCP_URL = "http://127.0.0.1:9979/mcp";
const GROUPS = ["MUSE", "ISP", "谷歌服务", "交易所", "人工智能", "YouTube", "兜底策略", "苹果服务"];
const CANDIDATES = {
  "谷歌服务": ["ISP", "vps-us", "proxy"],
  "交易所": ["Any-日本01|高速|TIKTOK解锁", "Any-日本02|高速|TIKTOK解锁", "Any-日本03|高速|TIKTOK解锁", "Any-日本04|高速|TIKTOK解锁"],
  "人工智能": ["Any-日本02|高速|TIKTOK解锁", "Any-日本01|高速|TIKTOK解锁", "ISP", "vps-us"],
  "YouTube": ["vps-us", "ISP", "proxy", "美国节点"],
  "兜底策略": ["vps-us", "ISP", "proxy", "direct"],
  "苹果服务": ["vps-us", "direct", "proxy"]
};
const MODES = [
  { id: "filter", label: "分流" },
  { id: "all_proxy", label: "全局" },
  { id: "all_direct", label: "直连" }
];

const C = {
  bg: Color.dynamic(new Color("#ffffff"), new Color("#1c1c1e")),
  cell: Color.dynamic(new Color("#f2f2f7"), new Color("#2c2c2e")),
  text: Color.dynamic(new Color("#1c1c1e"), new Color("#ffffff")),
  sub: Color.dynamic(new Color("#8e8e93"), new Color("#98989f")),
  accent: new Color("#0a84ff"),
  warn: new Color("#ff9f0a")
};

async function callApi(params) {
  const qs = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  const req = new Request(`${API}?${qs}`);
  req.timeoutInterval = 5;
  return await req.loadJSON();
}

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), "qx-widget-cache.json");

function saveCache(data) {
  try {
    fm.writeString(cachePath, JSON.stringify({ at: Date.now(), data }));
  } catch (e) {}
}

function loadCache() {
  try {
    if (fm.fileExists(cachePath)) return JSON.parse(fm.readString(cachePath));
  } catch (e) {}
  return null;
}

// policies[group] 是路由数组 [组名, 当前选择, ..., 叶子节点]
function selectedOf(policies, group) {
  const route = policies ? policies[group] : null;
  if (Array.isArray(route) && route.length > 1) return route[1];
  if (typeof route === "string") return route;
  return null;
}

function leafOf(policies, group) {
  const route = policies ? policies[group] : null;
  if (Array.isArray(route) && route.length > 2) return route[route.length - 1];
  return null;
}

let memoryDebug = "";
async function fetchMemory() {
  if (!MCP_TOKEN) { memoryDebug = "未填token"; return null; }
  const urls = [MCP_URL, "http://192.168.3.16:9979/mcp", "http://100.119.203.112:9979/mcp"];
  for (const url of urls) {
    try {
      const req = new Request(url);
      req.method = "POST";
      req.headers = {
        "Authorization": `Bearer ${MCP_TOKEN}`,
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream"
      };
      req.body = JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: "get_overview", arguments: {} }
      });
      req.timeoutInterval = 4;
      const raw = await req.loadString();
      const jsonText = raw.includes("data:")
        ? raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("")
        : raw;
      const res = JSON.parse(jsonText);
      const text = res && res.result && res.result.content && res.result.content[0]
        ? res.result.content[0].text : null;
      if (!text) { memoryDebug = "MCP无数据"; continue; }
      const overview = JSON.parse(text);
      if (overview.memory) { memoryDebug = ""; return overview.memory; }
      memoryDebug = "MCP无内存字段";
    } catch (e) {
      memoryDebug = "MCP连接失败";
    }
  }
  return null;
}

async function fetchStatus() {
  // 处理小组件交互动作（点模式按钮 / 点策略组格子）
  const actionId = args.widgetAction && args.widgetAction.id;
  if (actionId) {
    try {
      if (actionId.startsWith("mode:")) {
        const data = await callApi({ action: "set_mode", mode: actionId.slice(5) });
        saveCache(data);
        return { data, stale: false };
      }
      if (actionId.startsWith("cycle:")) {
        const group = actionId.slice(6);
        const cur = await callApi({ action: "status" });
        const cands = CANDIDATES[group] || [];
        const now = selectedOf(cur.policies, group);
        const idx = cands.indexOf(now);
        const next = cands[(idx + 1) % cands.length];
        const data = await callApi({ action: "set_policy", policy: group, node: next });
        saveCache(data);
        return { data, stale: false };
      }
    } catch (e) {
      // 动作失败就落到普通状态拉取
    }
  }
  try {
    const data = await callApi({ action: "status" });
    if (!data || !data.ok) throw new Error("bad response");
    if (typeof data.memory_bytes !== "number") {
      const mem = await fetchMemory();
      if (mem && typeof mem.footprint_bytes === "number") data.memory_bytes = mem.footprint_bytes;
    }
    saveCache(data);
    return { data, stale: false };
  } catch (e) {
    const cached = loadCache();
    if (cached) return { data: cached.data, stale: true, at: cached.at };
    return { data: null, stale: true };
  }
}

const GROUP_COLORS = {
  "MUSE": "#bf5af2", "ISP": "#30d158", "谷歌服务": "#0a84ff", "交易所": "#ffd60a",
  "人工智能": "#64d2ff", "YouTube": "#ff453a", "兜底策略": "#98989f", "苹果服务": "#f2f2f7"
};

function fmtBytes(n) {
  if (typeof n !== "number" || !isFinite(n)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n >= 100 ? n.toFixed(0) : n.toFixed(1)}${units[i]}`;
}

function statsLine(data) {
  const t = data.traffic || {};
  let line = `↑ ${fmtBytes(t.tx)}   ↓ ${fmtBytes(t.rx)}`;
  if (typeof data.memory_bytes === "number") {
    line += `   内存 ${(data.memory_bytes / 1048576).toFixed(1)}MB`;
  } else if (memoryDebug) {
    line += `   内存·${memoryDebug}`;
  }
  return line;
}

function shortName(name) {
  if (!name) return "—";
  return name.replace(/\|.*$/, "").trim();
}

function buildWidget(status) {
  const family = config.widgetFamily || "medium";
  const w = new ListWidget();
  const grad = new LinearGradient();
  grad.colors = [new Color("#14161f"), new Color("#1d2333")];
  grad.locations = [0, 1];
  grad.startPoint = new Point(0, 0);
  grad.endPoint = new Point(1, 1);
  w.backgroundGradient = grad;
  w.setPadding(10, 16, 10, 16);
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  const data = status.data;
  const mode = data ? data.running_mode : null;
  const white = new Color("#ffffff");
  const dim = new Color("#9aa3b2");
  const accent = new Color("#0a84ff");

  // 顶部：标题 + 模式分段按钮
  const head = w.addStack();
  head.centerAlignContent();
  const dot = head.addText("●");
  dot.font = Font.systemFont(9);
  dot.textColor = data && !status.stale ? new Color("#30d158") : new Color("#ff9f0a");
  head.addSpacer(6);
  const title = head.addText(family === "small" ? "QX" : "Quantumult X");
  title.lineLimit = 1;
  title.font = Font.boldSystemFont(15);
  title.textColor = white;
  head.addSpacer();
  if (family !== "small") {
    const seg = head.addStack();
    seg.backgroundColor = new Color("#ffffff", 0.08);
    seg.cornerRadius = 9;
    seg.setPadding(3, 3, 3, 3);
    seg.spacing = 2;
    for (const m of MODES) {
      const btn = seg.addStack();
      btn.cornerRadius = 7;
      btn.setPadding(4, 10, 4, 10);
      if (mode === m.id) btn.backgroundColor = accent;
      if (typeof btn.setAction === "function") btn.setAction(m.label, { id: `mode:${m.id}` });
      const t = btn.addText(m.label);
      t.font = Font.semiboldSystemFont(12);
      t.textColor = mode === m.id ? white : dim;
    }
  } else {
    const modeLabel = (MODES.find((m) => m.id === mode) || {}).label || "—";
    const t = head.addText(modeLabel);
    t.font = Font.semiboldSystemFont(12);
    t.textColor = accent;
  }

  if (!data) {
    w.addSpacer(10);
    const t1 = w.addText("连不上 QX");
    t1.font = Font.semiboldSystemFont(14);
    t1.textColor = new Color("#ff9f0a");
    w.addSpacer(4);
    const t2 = w.addText("确认 QX VPN 已开启、重写总开关已开、qx-widget 远程重写已添加");
    t2.font = Font.systemFont(11);
    t2.textColor = dim;
    t2.lineLimit = 3;
    return w;
  }

  if (family === "small") {
    w.addSpacer(8);
    for (const group of GROUPS.slice(0, 3)) {
      const block = w.addStack();
      block.layoutVertically();
      block.setPadding(4, 8, 4, 8);
      block.cornerRadius = 8;
      if (CANDIDATES[group] && typeof block.setAction === "function") {
        block.setAction(`切换 ${group}`, { id: `cycle:${group}` });
      }
      const nameRow = block.addStack();
      const gd = nameRow.addText("●");
      gd.font = Font.systemFont(7);
      gd.textColor = new Color(GROUP_COLORS[group] || "#98989f");
      nameRow.addSpacer(5);
      const name = nameRow.addText(group);
      name.font = Font.semiboldSystemFont(10);
      name.textColor = dim;
      name.lineLimit = 1;
      if (CANDIDATES[group]) {
        nameRow.addSpacer();
        const hint = nameRow.addText("⇄");
        hint.font = Font.systemFont(10);
        hint.textColor = accent;
      }
      const sel = selectedOf(data.policies, group);
      const leaf = leafOf(data.policies, group);
      const display = leaf && leaf !== sel ? `${sel} · ${shortName(leaf)}` : shortName(sel);
      const selText = block.addText(display);
      selText.font = Font.semiboldSystemFont(12);
      selText.textColor = white;
      selText.lineLimit = 1;
      selText.minimumScaleFactor = 0.7;
      w.addSpacer(4);
    }
    const foot = w.addText(status.stale ? "离线缓存" : statsLine(data) + (data.exit_ip ? `\n出口 ${data.exit_ip}` : ""));
    foot.font = Font.systemFont(10);
    foot.textColor = status.stale ? new Color("#ff9f0a") : dim;
    foot.minimumScaleFactor = 0.7;
    return w;
  }

  const limit = family === "large" || family === "extraLarge" ? 8 : 4;
  const groups = GROUPS.slice(0, limit);

  w.addSpacer(6);
  groups.forEach((group, i) => {
    const row = w.addStack();
    row.centerAlignContent();
    row.setPadding(family === "medium" ? 2 : 5, 8, family === "medium" ? 2 : 5, 8);
    row.cornerRadius = 8;
    if (CANDIDATES[group] && typeof row.setAction === "function") {
      row.setAction(`切换 ${group}`, { id: `cycle:${group}` });
    }
    const gd = row.addText("●");
    gd.font = Font.systemFont(7);
    gd.textColor = new Color(GROUP_COLORS[group] || "#98989f");
    row.addSpacer(7);
    const nameBox = row.addStack();
    nameBox.size = new Size(66, 0);
    const name = nameBox.addText(group);
    nameBox.addSpacer();
    name.font = Font.semiboldSystemFont(12);
    name.textColor = dim;
    name.lineLimit = 1;
    row.addSpacer();
    const sel = selectedOf(data.policies, group);
    const leaf = leafOf(data.policies, group);
    const display = leaf && leaf !== sel ? `${sel} · ${shortName(leaf)}` : shortName(sel);
    const selText = row.addText(display);
    selText.font = Font.semiboldSystemFont(12);
    selText.textColor = white;
    selText.lineLimit = 1;
    selText.minimumScaleFactor = 0.75;
    if (CANDIDATES[group]) {
      row.addSpacer(6);
      const hint = row.addText("⇄");
      hint.font = Font.systemFont(11);
      hint.textColor = accent;
    }
    if (i < groups.length - 1) {
      w.addSpacer(1);
      const line = w.addStack();
      line.backgroundColor = new Color("#ffffff", 0.06);
      line.size = new Size(0, 1);
      w.addSpacer(1);
    }
  });

  w.addSpacer(family === "large" || family === "extraLarge" ? 10 : 6);
  const footRow = w.addStack();
  footRow.centerAlignContent();
  const stats = footRow.addText(statsLine(data));
  stats.font = Font.semiboldSystemFont(11);
  stats.textColor = dim;
  stats.lineLimit = 1;
  footRow.addSpacer();
  const foot = footRow.addText(
    status.stale
      ? "离线缓存"
      : data.exit_ip
        ? `出口 ${data.exit_ip}`
        : `${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 更新`
  );
  foot.lineLimit = 1;
  foot.font = Font.systemFont(10);
  foot.textColor = status.stale ? new Color("#ff9f0a") : dim;

  return w;
}

const status = await fetchStatus();
const widget = buildWidget(status);
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();

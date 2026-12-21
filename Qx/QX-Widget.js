// Quantumult X 桌面小组件（Scriptable 版）
// 前置：QX 重写引用 qx-widget.snippet 并开启重写总开关，QX VPN 处于开启状态。
// 显示常用策略组当前选择；点顶部按钮切换运行模式（分流/全局/直连）；
// 点带候选列表的策略组格子，循环切换到下一个候选（iOS 17+ 交互小组件）。
// 想改显示的组：改 GROUPS；想改可切换的候选：改 CANDIDATES（候选名必须和 QX 策略组里的成员名完全一致）。

const API = "http://qx.lan/api";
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
    saveCache(data);
    return { data, stale: false };
  } catch (e) {
    const cached = loadCache();
    if (cached) return { data: cached.data, stale: true, at: cached.at };
    return { data: null, stale: true };
  }
}

function buildWidget(status) {
  const family = config.widgetFamily || "medium";
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(12, 14, 12, 14);
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  const data = status.data;
  const mode = data ? data.running_mode : null;

  // 顶部：标题 + 模式按钮
  const head = w.addStack();
  head.centerAlignContent();
  const title = head.addText("Quantumult X");
  title.font = Font.boldSystemFont(14);
  title.textColor = C.text;
  head.addSpacer();
  if (family !== "small" && typeof head.addButton === "function") {
    for (const m of MODES) {
      const label = mode === m.id ? `●${m.label}` : m.label;
      head.addButton(label, { id: `mode:${m.id}` });
      head.addSpacer(6);
    }
    if (typeof head.addRefreshButton === "function") head.addRefreshButton("↻");
  } else {
    const modeLabel = (MODES.find((m) => m.id === mode) || {}).label || "—";
    const t = head.addText(modeLabel);
    t.font = Font.semiboldSystemFont(12);
    t.textColor = C.accent;
  }

  w.addSpacer(8);

  if (!data) {
    const t1 = w.addText("连不上 QX");
    t1.font = Font.semiboldSystemFont(14);
    t1.textColor = C.warn;
    w.addSpacer(4);
    const t2 = w.addText("确认 QX VPN 已开启、重写总开关已开、qx-widget 远程重写已添加");
    t2.font = Font.systemFont(11);
    t2.textColor = C.sub;
    t2.lineLimit = 3;
    return w;
  }

  const limit = family === "small" ? 2 : family === "large" || family === "extraLarge" ? 8 : 6;
  const groups = GROUPS.slice(0, limit);
  const cols = family === "small" ? 1 : 2;

  for (let i = 0; i < groups.length; i += cols) {
    const row = w.addStack();
    row.spacing = 8;
    for (let j = 0; j < cols && i + j < groups.length; j++) {
      const group = groups[i + j];
      const cell = row.addStack();
      cell.layoutVertically();
      cell.backgroundColor = C.cell;
      cell.cornerRadius = 10;
      cell.setPadding(7, 10, 7, 10);
      if (CANDIDATES[group] && typeof cell.setAction === "function") {
        cell.setAction(`切换 ${group}`, { id: `cycle:${group}` });
      }
      const nameRow = cell.addStack();
      const name = nameRow.addText(group);
      name.font = Font.semiboldSystemFont(11);
      name.textColor = C.sub;
      name.lineLimit = 1;
      if (CANDIDATES[group]) {
        nameRow.addSpacer();
        const hint = nameRow.addText("⇄");
        hint.font = Font.systemFont(10);
        hint.textColor = C.accent;
      }
      cell.addSpacer(2);
      const sel = selectedOf(data.policies, group) || "—";
      const leaf = leafOf(data.policies, group);
      const selText = cell.addText(leaf && leaf !== sel ? `${sel} → ${leaf}` : sel);
      selText.font = Font.semiboldSystemFont(12);
      selText.textColor = C.text;
      selText.lineLimit = 1;
      selText.minimumScaleFactor = 0.7;
    }
    if (i + cols < groups.length) w.addSpacer(8);
  }

  if (family === "large" || family === "extraLarge") {
    w.addSpacer();
    const foot = w.addText(
      status.stale
        ? `离线缓存 · ${new Date(status.at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`
        : `QX ${data.version || ""} · ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 更新`
    );
    foot.font = Font.systemFont(10);
    foot.textColor = status.stale ? C.warn : C.sub;
  } else if (status.stale) {
    w.addSpacer(6);
    const foot = w.addText("离线缓存");
    foot.font = Font.systemFont(10);
    foot.textColor = C.warn;
  }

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

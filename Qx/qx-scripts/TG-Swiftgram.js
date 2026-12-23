/**
 * Quantumult X - Telegram 链接跳转 Swiftgram
 * 把 t.me / telegram.me / telegram.dog 链接重定向到 sg://（Swiftgram 专属 scheme）
 * 配合 TG-Swiftgram.snippet 使用（script-request-header）
 */

const SCHEME = "sg";

function convert(raw) {
  const m = raw.match(/^https?:\/\/(?:t\.me|telegram\.me|telegram\.dog)(?::(?:80|443))?(\/[^#]*)?(?:#.*)?$/i);
  if (!m) return null;
  const pathQuery = m[1] || "/";
  const qIndex = pathQuery.indexOf("?");
  const path = qIndex >= 0 ? pathQuery.slice(0, qIndex) : pathQuery;
  const query = qIndex >= 0 ? pathQuery.slice(qIndex + 1) : "";
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return null;

  const params = new URLSearchParams(query);
  const build = (action, pairs) => {
    const qs = pairs.filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
    return `${SCHEME}://${action}${qs ? "?" + qs : ""}`;
  };

  const first = parts[0];

  // 邀请链接 t.me/+hash 或 t.me/joinchat/hash
  if (first.startsWith("+") && first.length > 1) {
    return build("join", [["invite", first.slice(1)]]);
  }
  if (/^joinchat$/i.test(first) && parts[1]) {
    return build("join", [["invite", parts[1]]]);
  }
  // 私有频道消息 t.me/c/<id>/<post>
  if (/^c$/i.test(first) && parts[1]) {
    return build("privatepost", [["channel", parts[1]], ["post", parts[2]]]);
  }
  // 贴纸/表情/主题
  if (/^addstickers$/i.test(first) && parts[1]) {
    return build("addstickers", [["set", parts[1]]]);
  }
  if (/^addemoji$/i.test(first) && parts[1]) {
    return build("addemoji", [["set", parts[1]]]);
  }
  if (/^addtheme$/i.test(first) && parts[1]) {
    return build("addtheme", [["slug", parts[1]]]);
  }
  // 分享 t.me/share/url?url=..&text=..
  if (/^share$/i.test(first)) {
    return build("msg_url", [["url", params.get("url")], ["text", params.get("text")]]);
  }
  // 代理 t.me/proxy?server=..&port=..&secret=..
  if (/^proxy$/i.test(first)) {
    return build("proxy", [["server", params.get("server")], ["port", params.get("port")], ["secret", params.get("secret")]]);
  }
  if (/^socks$/i.test(first)) {
    return build("socks", [["server", params.get("server")], ["port", params.get("port")], ["user", params.get("user")], ["pass", params.get("pass")]]);
  }
  // 其他保留路径（login/auth/boost 等）不拦截，放行原链接
  if (/^(login|auth|boost|confirmphone|setlanguage|iv|invoice|giftcode|addlist|addcollection|auction|nft|call|contact|m|s|a|k|z|web|apps)$/i.test(first)) {
    return null;
  }
  // 公开用户名 / 频道 / Bot：t.me/<domain>[/<post>]，透传 start 等参数
  const pairs = [["domain", first]];
  if (parts[1] && /^\d+$/.test(parts[1])) pairs.push(["post", parts[1]]);
  for (const key of ["start", "startgroup", "startchannel", "startapp", "startattach", "attach", "game", "mode", "profile", "direct", "text", "videochat", "livestream", "voicechat", "thread", "comment", "single", "t"]) {
    if (params.has(key)) pairs.push([key, params.get(key)]);
  }
  return build("resolve", pairs);
}

const target = convert($request.url);
if (target) {
  $done({
    status: "HTTP/1.1 302 Found",
    headers: { Location: target },
    body: "",
  });
} else {
  $done({});
}


/**
 * Quantumult X - TestFlight 多链接监控 Pro
 * 自动模式：满员静默，开放及状态变化时通知
 * 手动模式：每次检测完成都发送状态通知
 */

const APPS = [
  {
    name: "ipadn qx",
    url: "https://testflight.apple.com/join/VCIvwk2g"
  },
];

const TIMEOUT = 15000;
const SCRIPT_START = Date.now(); // 耗时定位：区分请求慢 vs 引擎被系统挂起
const PREFIX = "TF_MULTI_PRO_";

// 从任务 URL 参数读取模式
const sourcePath = $environment.sourcePath || "";
const MODE = /[?&#]mode=manual(?:&|$)/i.test(sourcePath)
  ? "manual"
  : "auto";

function getTime() {
  return new Date().toLocaleString("zh-CN", {
    hour12: false
  });
}

function notify(app, title, state) {
  const labels = {
    open: "🟢 有名额 / 可以尝试加入",
    full: "🔴 名额已满",
    closed: "⚫ 暂停接受新测试者",
    unknown: "⚠️ 状态无法判断"
  };

  $notify(
    "🚀 " + app.name,
    title,
    "项目：" + app.name +
    "\n当前状态：" + (labels[state] || state) +
    "\n检测时间：" + getTime() +
    "\n加入链接：" + app.url
  );
}

function check(app) {
  const fetchStart = Date.now();
  return $task.fetch({
    url: app.url + "?_=" + Date.now(),
    method: "GET",
    timeout: TIMEOUT,
    headers: {
      "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
      "Accept": "text/html,application/xhtml+xml",
      "Accept-Language": "en-US,en;q=0.9",
      "Cache-Control": "no-cache"
    }
  }).then(resp => {
    const fetchMs = Date.now() - fetchStart;
    const totalMs = Date.now() - SCRIPT_START;
    console.log(app.name + " 耗时：请求 " + fetchMs + "ms，脚本累计 " + totalMs + "ms");
    if (totalMs > 10000) {
      console.log(app.name + " ⚠️ 本次运行超过 10 秒：请求占 " + fetchMs + "ms，其余 " + (totalMs - fetchMs) + "ms 为引擎调度/挂起");
    }

    if (resp.statusCode !== 200) {
      console.log(app.name + " HTTP异常：" + resp.statusCode);
      if (MODE === "manual") {
        notify(app, "检测失败", "unknown");
      }
      return;
    }

    const html = resp.body || "";
    let state = "unknown";

    if (
      /This beta is full/i.test(html) ||
      /测试版已满|测试人员已满/.test(html)
    ) {
      state = "full";
    } else if (
      /This beta isn't accepting/i.test(html) ||
      /This beta is not accepting/i.test(html) ||
      /This beta is no longer accepting/i.test(html)
    ) {
      state = "closed";
    } else if (
      /Start Testing/i.test(html) ||
      /Join the beta/i.test(html)
    ) {
      state = "open";
    }

    const key = PREFIX + app.url;
    const oldState = $prefs.valueForKey(key) || "unknown";

    console.log(
      app.name + " 当前：" + state +
      "，上次：" + oldState +
      "，模式：" + MODE
    );

    if (state === "unknown") {
      if (MODE === "manual") {
        notify(app, "检测结果：无法判断", "unknown");
      }
      return;
    }

    // 手动模式：每次检测都通知
    if (MODE === "manual") {
      notify(app, "手动检测结果", state);
    }

    // 自动模式：满员静默，开放时通知
    if (MODE === "auto") {
      if (state === "open" && oldState !== "open") {
        notify(app, "🎉 可能开放名额！", "open");
      }

      if (state === "full" && oldState === "open") {
        notify(app, "名额可能再次满员", "full");
      }

      if (state === "closed" && oldState === "open") {
        notify(app, "测试暂时关闭", "closed");
      }
    }

    $prefs.setValueForKey(state, key);

  }).catch(error => {
    const fetchMs = Date.now() - fetchStart;
    const totalMs = Date.now() - SCRIPT_START;
    console.log(app.name + " 请求失败：" + error + "（请求耗时 " + fetchMs + "ms，脚本累计 " + totalMs + "ms）");

    if (MODE === "manual") {
      notify(app, "网络检测失败", "unknown");
    }
  });
}

let index = 0;

function next() {
  if (index >= APPS.length) {
    console.log("所有 TestFlight 链接检测完成，总耗时 " + (Date.now() - SCRIPT_START) + "ms");
    $done();
    return;
  }

  check(APPS[index++]).then(next);
}

console.log(
  "开始检测，共 " + APPS.length +
  " 个项目，模式：" + MODE
);

next();

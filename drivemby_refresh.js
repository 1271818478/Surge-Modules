const VERSION = "v1";
/*
 * Drivemby 指定目录刷新 - Surge 识别转存
 *
 * 模式：
 * - discover（默认）：只记录请求方法、主机、路径和响应状态，不记录查询参数、
 *   请求头或正文，不触发刷新。用于确认 115 / 光鸭 App 实际调用的转存接口。
 * - active：识别到已知转存接口且响应表示成功后，调用 Drivemby 刷新通知。
 *
 * 模块参数：
 * - mode=discover|active
 * - token=<Drivemby API 令牌>（仅 active 需要；只保存在本机模块参数中）
 * - delay=8（转存成功后等待秒数，给网盘索引留时间；默认 8）
 * - debounce=60（同一网盘最小刷新间隔秒数；默认 60）
 */

const REFRESH_URL = "https://drivemby.com/api/hooks/refresh";
const STORE_KEY = "drivemby_refresh_last_v1";

const TARGETS = {
  pan115: { drive: "pan115", path: "/最近接收/电视剧", label: "115" },
  guangyapan: { drive: "guangyapan", path: "/最近接收/剧集", label: "光鸭" },
};

function parseArgument() {
  const result = {};
  const raw = typeof $argument === "string" ? $argument : "";
  raw.split("&").forEach((part) => {
    if (!part) return;
    const index = part.indexOf("=");
    if (index < 0) {
      result[decodeURIComponent(part)] = "true";
      return;
    }
    const key = decodeURIComponent(part.slice(0, index));
    const value = decodeURIComponent(part.slice(index + 1));
    result[key] = value;
  });
  return result;
}

function parseUrl(url) {
  const match = String(url || "").match(/^https?:\/\/([^\/:?#]+)(?::\d+)?([^?#]*)/i);
  return {
    host: match ? match[1].toLowerCase() : "",
    path: match && match[2] ? match[2] : "/",
  };
}

function driveForHost(host) {
  if (host === "api.guangyapan.com" || host.endsWith(".guangyapan.com")) {
    return "guangyapan";
  }
  if (
    host === "115.com" ||
    host.endsWith(".115.com") ||
    host === "115cdn.com" ||
    host.endsWith(".115cdn.com")
  ) {
    return "pan115";
  }
  return null;
}

function isKnownTransfer(drive, host, path, url) {
  if (drive === "pan115") {
    if (/\/share\/receive\/?$/i.test(path)) return true;
    if (/\/clouddrive\/share\/sharepage\/save\/?$/i.test(path)) return true;
    if (/ac=add_task_urls?(?:&|$)/i.test(url)) return true;
    return false;
  }

  if (drive === "guangyapan") {
    if (/\/cloudcollection\/v1\/create_task\/?$/i.test(path)) return true;
    if (/\/userres\/v1\/restore_share\/?$/i.test(path)) return true;
    return false;
  }

  return false;
}

function responseSucceeded(status, body) {
  if (status < 200 || status >= 300) return false;
  if (!body) return true;

  let data;
  try {
    data = JSON.parse(body);
  } catch (_) {
    return true;
  }

  if (data.state === false || data.status === false || data.success === false || data.ok === false) {
    return false;
  }

  const values = [data.state, data.status, data.code, data.errno, data.error_code];
  for (const value of values) {
    if (value === undefined || value === null) continue;
    if (value === true || value === 0 || value === "0") return true;
    if (typeof value === "string" && /^(ok|success|succeeded|true)$/i.test(value)) {
      return true;
    }
    if (typeof value === "number" && value !== 0) return false;
    if (typeof value === "string" && /fail|error|invalid|denied/i.test(value)) {
      return false;
    }
  }

  if (data.success === false || data.ok === false) return false;
  return true;
}

function notify(title, subtitle, body) {
  if (typeof $notification !== "undefined" && $notification.post) {
    $notification.post(title, subtitle || "", body || "");
  }
}

function readLast() {
  try {
    return JSON.parse($persistentStore.read(STORE_KEY) || "{}");
  } catch (_) {
    return {};
  }
}

function writeLast(value) {
  $persistentStore.write(JSON.stringify(value), STORE_KEY);
}

function refresh(target, token, attempt, done) {
  const options = {
    url: REFRESH_URL,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ drive: target.drive, path: target.path }),
    timeout: 10,
  };

  $httpClient.post(options, (error, response, data) => {
    const status = response ? response.status || response.statusCode || 0 : 0;
    if (!error && status >= 200 && status < 300) {
      console.log(
        `[Drivemby] ${target.label} 刷新通知已接受，HTTP ${status}，目录 ${target.path}`
      );
      notify("Drivemby 刷新已触发", target.label, target.path);
      done();
      return;
    }

    console.log(
      `[Drivemby] ${target.label} 刷新通知失败，第 ${attempt}/3 次，HTTP ${status || "无响应"}`
    );
    if (attempt >= 3) {
      notify(
        "Drivemby 刷新失败",
        target.label,
        `已重试 3 次，HTTP ${status || "无响应"}`
      );
      done();
      return;
    }

    const waitMs = attempt === 1 ? 2000 : 5000;
    setTimeout(() => refresh(target, token, attempt + 1, done), waitMs);
  });
}

function main() {
  const args = parseArgument();
  const mode = (args.mode || "discover").toLowerCase();
  const request = typeof $request !== "undefined" ? $request : {};
  const response = typeof $response !== "undefined" ? $response : {};
  const url = request.url || "";
  const method = request.method || "GET";
  const status = response.status || response.statusCode || 0;
  const parsed = parseUrl(url);
  const drive = driveForHost(parsed.host);

  if (!drive) {
    $done({});
    return;
  }

  const target = TARGETS[drive];
  const known = isKnownTransfer(drive, parsed.host, parsed.path, url);

  // 只记录定位接口所需的最少信息：不记录查询参数、请求头、正文或文件名。
  console.log(
    `[Drivemby][${mode}] ${target.label} ${method} ${parsed.host}${parsed.path} -> HTTP ${status}${known ? " [候选转存接口]" : ""}`
  );

  if (mode !== "active") {
    $done({});
    return;
  }

  if (!known || !responseSucceeded(status, response.body)) {
    $done({});
    return;
  }

  const token = args.token && args.token !== "YOUR_TOKEN" ? args.token : "";
  if (!token) {
    console.log("[Drivemby] active 模式缺少 token，未触发刷新");
    notify("Drivemby 未配置令牌", target.label, "请在模块参数中填写 token");
    $done({});
    return;
  }

  const now = Date.now();
  const debounceSeconds = Math.max(0, Number(args.debounce || 60) || 0);
  const last = readLast();
  if (last[drive] && now - last[drive] < debounceSeconds * 1000) {
    console.log(`[Drivemby] ${target.label} 在防抖间隔内，跳过重复刷新`);
    $done({});
    return;
  }
  last[drive] = now;
  writeLast(last);

  const delaySeconds = Math.max(0, Math.min(30, Number(args.delay || 8) || 0));
  console.log(
    `[Drivemby] 已识别 ${target.label} 转存成功，${delaySeconds} 秒后刷新 ${target.path}`
  );

  setTimeout(() => {
    refresh(target, token, 1, () => $done({}));
  }, delaySeconds * 1000);
}

main();

const VERSION = "v1";
/*
 * 九号出行每日自动签到（Surge）
 *
 * 三种运行模式（由模块 argument 明确区分）：
 * 1. mode=capture：打开九号出行签到页时，自动保存 Authorization 与 deviceId。
 * 2. mode=sign：cron 每天 09:00 或 generic 手动入口，读取已保存凭据并签到。
 * 3. 无参数兼容模式：仅真实九号签到接口请求进入 capture；编辑器模拟请求进入 sign。
 *
 * 凭据只保存在 Surge 本地 $persistentStore，不写入脚本或日志。
 * 版本：2026-12-16 retry-v2（网络断连自动重试，最多 5 次）
 */

const STORE_KEY = "ninebot_sign_credentials_v1";
const BASE_URL = "https://cn-cbu-gateway.ninebot.com/portal/api/user-sign/v2";
const DEFAULT_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) " +
  "AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Segway v6";

let finished = false;

function finish(result) {
  if (finished) return;
  finished = true;
  $done(result || {});
}

function finishWithMessage(title, body, style) {
  notify(title, body);
  console.log("[九号签到] " + title + "：" + body);
  if (typeof $input !== "undefined" && $input) {
    finish({ title: title, content: body, style: style || "info" });
  } else {
    finish({});
  }
}

function notify(title, body) {
  $notification.post(title, "", body);
}

function parseJSON(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch (_) {
    return null;
  }
}

function headerValue(headers, name) {
  if (!headers) return "";

  if (Array.isArray(headers)) {
    const item = headers.find(
      (entry) => String(entry.field || "").toLowerCase() === name.toLowerCase()
    );
    return item ? String(item.value || "") : "";
  }

  const key = Object.keys(headers).find(
    (item) => item.toLowerCase() === name.toLowerCase()
  );
  return key ? String(headers[key] || "") : "";
}

function argumentValue(name) {
  if (typeof $argument !== "string" || !$argument) return "";
  const match = $argument.match(
    new RegExp("(?:^|&)" + name + "=([^&]*)", "i")
  );
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch (_) {
    return match[1];
  }
}

function readCredentials() {
  const stored = parseJSON($persistentStore.read(STORE_KEY)) || {};
  return {
    authorization:
      argumentValue("authorization") || stored.authorization || "",
    deviceId:
      argumentValue("deviceId") ||
      argumentValue("device_id") ||
      stored.deviceId ||
      "",
    userAgent: stored.userAgent || DEFAULT_UA,
  };
}

function captureCredentials() {
  const headers = $request.headers || {};
  const authorization = headerValue(headers, "Authorization");
  const body = parseJSON($request.body) || {};
  const deviceId =
    body.deviceId ||
    body.device_id ||
    headerValue(headers, "deviceId") ||
    headerValue(headers, "device_id") ||
    headerValue(headers, "device-id");
  const userAgent = headerValue(headers, "User-Agent") || DEFAULT_UA;

  if (!authorization && !deviceId) {
    console.log("[九号签到] 请求中未找到 Authorization 或 deviceId");
    finish();
    return;
  }

  const previous = parseJSON($persistentStore.read(STORE_KEY)) || {};
  const next = {
    authorization: authorization || previous.authorization || "",
    deviceId: deviceId || previous.deviceId || "",
    userAgent,
    updatedAt: Date.now(),
  };

  const changed =
    next.authorization !== previous.authorization ||
    next.deviceId !== previous.deviceId;

  $persistentStore.write(JSON.stringify(next), STORE_KEY);

  if (next.authorization && next.deviceId) {
    console.log("[九号签到] 凭据已保存");
    if (changed) {
      notify("九号出行", "签到凭据已保存，每天 09:00 自动签到");
    }
  } else {
    console.log("[九号签到] 凭据不完整，请打开签到页后再试");
    if (changed) {
      notify("九号出行", "凭据不完整，请在 App 内打开一次签到页");
    }
  }

  finish();
}

function request(method, path, credentials, body, callback) {
  const options = {
    url: BASE_URL + path,
    timeout: 15,
    headers: {
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "zh-CN,zh-Hans;q=0.9",
      Authorization: credentials.authorization,
      "Content-Type": "application/json",
      Origin: "https://h5-bj.ninebot.com",
      Referer: "https://h5-bj.ninebot.com/",
      "User-Agent": credentials.userAgent || DEFAULT_UA,
      from_platform_1: "1",
      language: "zh",
    },
  };

  if (body !== undefined) options.body = JSON.stringify(body);

  $httpClient[method](options, (error, response, data) => {
    if (error) {
      callback(new Error(String(error)));
      return;
    }

    const status = response && (response.status || response.statusCode);
    const result = parseJSON(data);

    if (!result) {
      callback(new Error("服务器返回内容无法解析" + (status ? "（HTTP " + status + "）" : "")));
      return;
    }

    if (status && status >= 400) {
      callback(
        new Error(
          result.msg || result.message || "请求失败（HTTP " + status + "）"
        )
      );
      return;
    }

    callback(null, result);
  });
}

function resultError(result, fallback) {
  return result.msg || result.message || fallback;
}

function signedMessage(data, prefix) {
  const days =
    data && data.consecutiveDays !== undefined
      ? "，连续签到 " + data.consecutiveDays + " 天"
      : "";
  return prefix + days;
}

const MAX_ATTEMPTS = 5;
const RETRY_DELAYS_MS = [2000, 5000, 10000, 15000];

function isNetworkError(error) {
  const message = String((error && error.message) || error || "");
  return /socket|timed? ?out|network|connection|closed|reset|unreachable|dns|ssl|tls/i.test(message);
}

function runSignIn() {
  const credentials = readCredentials();

  if (!credentials.authorization || !credentials.deviceId) {
    finishWithMessage(
      "九号签到失败",
      "尚未保存完整凭据，请先启用模块并在九号出行 App 打开一次签到页",
      "error"
    );
    return;
  }

  attemptSignIn(credentials, 1);
}

function attemptSignIn(credentials, attempt) {
  function fail(error) {
    if (isNetworkError(error) && attempt < MAX_ATTEMPTS) {
      const delay = RETRY_DELAYS_MS[attempt - 1] || 5000;
      console.log(
        "[九号签到] 第 " + attempt + " 次连接失败：" + error.message +
        "，" + delay / 1000 + " 秒后重试"
      );
      setTimeout(() => attemptSignIn(credentials, attempt + 1), delay);
      return;
    }
    finishWithMessage(
      "九号签到失败",
      error.message + (attempt > 1 ? "（已重试 " + attempt + " 次）" : ""),
      "error"
    );
  }

  request(
    "get",
    "/status?t=" + Date.now(),
    credentials,
    undefined,
    (statusError, statusResult) => {
      if (statusError) { fail(statusError); return; }

      if (statusResult.code !== 0) {
        finishWithMessage(
          "九号签到失败",
          resultError(statusResult, "签到状态查询失败，凭据可能已失效"),
          "error"
        );
        return;
      }

      const statusData = statusResult.data || {};
      if (statusData.currentSignStatus === 1) {
        finishWithMessage(
          "九号出行",
          signedMessage(statusData, "今天已经签到"),
          "good"
        );
        return;
      }

      request(
        "post",
        "/sign",
        credentials,
        { deviceId: credentials.deviceId },
        (signError, signResult) => {
          if (signError) { fail(signError); return; }

          if (signResult.code !== 0) {
            // 若上一次 POST 实际已成功但响应丢失，重查状态确认，避免误报失败。
            request(
              "get",
              "/status?t=" + Date.now(),
              credentials,
              undefined,
              (recheckError, recheckResult) => {
                if (!recheckError && recheckResult.code === 0 &&
                    recheckResult.data && recheckResult.data.currentSignStatus === 1) {
                  finishWithMessage(
                    "九号出行",
                    signedMessage(recheckResult.data, "今天已经签到"),
                    "good"
                  );
                } else {
                  finishWithMessage(
                    "九号签到失败",
                    resultError(signResult, "签到请求被服务器拒绝"),
                    "error"
                  );
                }
              }
            );
            return;
          }

          request(
            "get",
            "/status?t=" + Date.now(),
            credentials,
            undefined,
            (verifyError, verifyResult) => {
              if (
                !verifyError &&
                verifyResult.code === 0 &&
                verifyResult.data &&
                verifyResult.data.currentSignStatus === 1
              ) {
                finishWithMessage(
                  "九号出行",
                  signedMessage(verifyResult.data, "签到成功"),
                  "good"
                );
              } else if (verifyError) {
                fail(verifyError);
              } else {
                finishWithMessage(
                  "九号出行",
                  "签到请求已提交，但复查未确认，请打开 App 核实",
                  "alert"
                );
              }
            }
          );
        }
      );
    }
  );
}

function determineMode() {
  const explicitMode = argumentValue("mode").toLowerCase();
  if (explicitMode === "capture" || explicitMode === "sign") {
    return explicitMode;
  }

  const scriptType =
    typeof $script !== "undefined" && $script && $script.type
      ? String($script.type).toLowerCase()
      : "";
  if (scriptType === "http-request") return "capture";
  if (scriptType === "cron" || scriptType === "generic") return "sign";

  const requestUrl =
    typeof $request !== "undefined" && $request && $request.url
      ? String($request.url)
      : "";
  if (
    /^https:\/\/cn-cbu-gateway\.ninebot\.com\/portal\/api\/user-sign\/v2\/(status|sign)(?:\?.*)?$/.test(
      requestUrl
    )
  ) {
    return "capture";
  }

  // Surge 脚本编辑器会注入模拟 $request；它不是九号真实接口，
  // 因此按手动签到处理，避免误入获取凭据模式。
  return "sign";
}

const MODE = determineMode();

try {
  const scriptType =
    typeof $script !== "undefined" && $script && $script.type
      ? String($script.type)
      : "unknown";
  const trigger =
    typeof $trigger !== "undefined" && $trigger ? String($trigger) : "auto";
  console.log(
    "[九号签到] 开始运行 mode=" + MODE + " type=" + scriptType + " trigger=" + trigger
  );

  if (MODE === "capture") {
    captureCredentials();
  } else {
    runSignIn();
  }
} catch (error) {
  console.log("[九号签到] 脚本异常：" + String(error));
  if (MODE !== "capture") {
    finishWithMessage(
      "九号签到失败",
      "脚本异常，请查看 Surge 脚本日志",
      "error"
    );
  } else {
    finish({});
  }
}

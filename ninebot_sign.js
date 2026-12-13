/*
 * 九号出行每日自动签到（Surge）
 *
 * 两种运行模式：
 * 1. http-request：打开九号出行签到页时，自动保存 Authorization 与 deviceId。
 * 2. cron / 手动运行：读取已保存凭据，查询状态；未签到时提交签到并复查。
 *
 * 凭据只保存在 Surge 本地 $persistentStore，不写入脚本或日志。
 */

const STORE_KEY = "ninebot_sign_credentials_v1";
const BASE_URL = "https://cn-cbu-gateway.ninebot.com/portal/api/user-sign/v2";
const DEFAULT_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) " +
  "AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Segway v6";

let finished = false;

function finish() {
  if (finished) return;
  finished = true;
  $done({});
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

function runSignIn() {
  const credentials = readCredentials();

  if (!credentials.authorization || !credentials.deviceId) {
    notify(
      "九号签到失败",
      "尚未保存完整凭据，请先启用模块并在九号出行 App 打开一次签到页"
    );
    finish();
    return;
  }

  request(
    "get",
    "/status?t=" + Date.now(),
    credentials,
    undefined,
    (statusError, statusResult) => {
      if (statusError) {
        notify("九号签到失败", statusError.message);
        finish();
        return;
      }

      if (statusResult.code !== 0) {
        notify(
          "九号签到失败",
          resultError(statusResult, "签到状态查询失败，凭据可能已失效")
        );
        finish();
        return;
      }

      const statusData = statusResult.data || {};
      if (statusData.currentSignStatus === 1) {
        notify("九号出行", signedMessage(statusData, "今天已经签到"));
        finish();
        return;
      }

      request(
        "post",
        "/sign",
        credentials,
        { deviceId: credentials.deviceId },
        (signError, signResult) => {
          if (signError) {
            notify("九号签到失败", signError.message);
            finish();
            return;
          }

          if (signResult.code !== 0) {
            notify(
              "九号签到失败",
              resultError(signResult, "签到请求被服务器拒绝")
            );
            finish();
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
                notify(
                  "九号出行",
                  signedMessage(verifyResult.data, "签到成功")
                );
              } else {
                notify(
                  "九号出行",
                  "签到请求已提交，但复查未确认，请打开 App 核实"
                );
              }
              finish();
            }
          );
        }
      );
    }
  );
}

try {
  if (typeof $request !== "undefined" && $request && $request.url) {
    captureCredentials();
  } else {
    runSignIn();
  }
} catch (error) {
  console.log("[九号签到] 脚本异常：" + String(error));
  if (typeof $request === "undefined" || !$request) {
    notify("九号签到失败", "脚本异常，请查看 Surge 脚本日志");
  }
  finish();
}

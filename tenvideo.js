// 腾讯视频自动签到（Surge / Loon 通用）
// 作者：Fabio 为 Marc 定制，2026-12-18
// 原理：
//   1) 打开腾讯视频网页/App 时，拦截 auth_refresh 请求，保存 Cookie 和刷新链接
//   2) 每天定时：先用刷新链接续期 vqq_vusession，再调用签到接口
//   3) 结果通过系统通知推送
// 说明：签到奖励（V力值/成长值）通常需要 VIP 会员；非 VIP 可能签到失败或无奖励。

const KEY_COOKIE = "tenvideo_cookie";
const KEY_REFRESH_URL = "tenvideo_refresh_url";
const KEY_UA = "tenvideo_ua";

const isLoon = typeof $loon !== "undefined";
const isSurge = typeof $httpClient !== "undefined" && !isLoon;

function read(key) {
  if (typeof $persistentStore !== "undefined") return $persistentStore.read(key);
  return null;
}
function write(value, key) {
  if (typeof $persistentStore !== "undefined") return $persistentStore.write(value, key);
  return false;
}
function notify(title, subtitle, body) {
  if (typeof $notification !== "undefined") $notification.post(title, subtitle || "", body || "");
  else console.log(title + " " + (subtitle || "") + " " + (body || ""));
}
function done(value) {
  if (typeof $done !== "undefined") $done(value || {});
}

// ---------- 抓 Cookie 模式 ----------
if (typeof $request !== "undefined" && $request && $request.url) {
  const url = $request.url;
  const headers = $request.headers || {};
  const cookie = headers["Cookie"] || headers["cookie"] || "";
  const ua = headers["User-Agent"] || headers["user-agent"] || "";
  if (cookie && cookie.indexOf("vqq_vusession") !== -1) {
    const old = read(KEY_COOKIE);
    write(cookie, KEY_COOKIE);
    if (url.indexOf("auth_refresh") !== -1) write(url, KEY_REFRESH_URL);
    if (ua) write(ua, KEY_UA);
    if (old !== cookie) notify("腾讯视频签到", "获取 Cookie 成功", "之后每天会自动签到，可手动运行一次脚本测试");
    console.log("[tenvideo] cookie captured, length=" + cookie.length);
  }
  done({});
} else {
  // ---------- 签到模式 ----------
  signIn();
}

function httpGet(options) {
  return new Promise((resolve, reject) => {
    $httpClient.get(options, (error, response, data) => {
      if (error) reject(error);
      else resolve({ response: response || {}, data: data || "" });
    });
  });
}

function replaceSession(cookie, session) {
  if (!session) return cookie;
  if (/vqq_vusession=[^;]*/.test(cookie)) {
    return cookie.replace(/vqq_vusession=[^;]*/, "vqq_vusession=" + session);
  }
  return cookie.replace(/;?\s*$/, "; vqq_vusession=" + session + ";");
}

async function signIn() {
  let cookie = read(KEY_COOKIE);
  const refreshUrl = read(KEY_REFRESH_URL);
  const ua = read(KEY_UA) || "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

  if (!cookie) {
    notify("腾讯视频签到", "还没有 Cookie", "先打开腾讯视频网页 v.qq.com 登录一次，再运行本脚本");
    return done();
  }

  try {
    // 1) 刷新 vqq_vusession
    if (refreshUrl) {
      try {
        const r = await httpGet({
          url: refreshUrl,
          headers: { Cookie: cookie, Referer: "https://v.qq.com/", "User-Agent": ua },
        });
        const setCookie = (r.response.headers || {})["Set-Cookie"] || (r.response.headers || {})["set-cookie"] || "";
        const m = /vqq_vusession=([^;]+)/.exec(setCookie);
        if (m) {
          cookie = replaceSession(cookie, m[1]);
          write(cookie, KEY_COOKIE);
          console.log("[tenvideo] session refreshed");
        }
      } catch (e) {
        console.log("[tenvideo] refresh failed: " + e);
      }
    }

    const headers = {
      Cookie: cookie,
      Referer: "https://vip.video.qq.com/",
      "User-Agent": ua,
    };

    // 2) 新版任务系统签到
    let resultText = "";
    try {
      const r = await httpGet({
        url: "https://vip.video.qq.com/rpc/trpc.new_task_system.task_system.TaskSystem/CheckIn?rpc_data=%7B%7D",
        headers: headers,
      });
      resultText = r.data;
      console.log("[tenvideo] CheckIn resp: " + resultText.slice(0, 300));
    } catch (e) {
      console.log("[tenvideo] CheckIn failed: " + e);
    }

    const scoreMatch = /check_in_score"\s*:\s*(\d+)/.exec(resultText);
    if (scoreMatch) {
      notify("腾讯视频签到", "签到成功", "获得 " + scoreMatch[1] + " 分");
      return done();
    }
    if (/already|已签到|重复/.test(resultText)) {
      notify("腾讯视频签到", "今天已签到", "");
      return done();
    }

    // 3) 旧版 V力值签到兜底
    const r2 = await httpGet({
      url: "https://vip.video.qq.com/fcgi-bin/comm_cgi?name=hierarchical_task_system&cmd=2",
      headers: headers,
    });
    const t2 = r2.data;
    console.log("[tenvideo] comm_cgi resp: " + t2.slice(0, 300));
    if (/Account Verify Error|登录|失效/.test(t2) && !/score|point|V力/.test(t2)) {
      notify("腾讯视频签到", "Cookie 可能已失效", "重新打开腾讯视频网页登录一次获取新 Cookie");
    } else {
      const s2 = /(?:score|point)"?\s*[:=]\s*"?(\d+)/.exec(t2);
      notify("腾讯视频签到", "签到完成", s2 ? "获得 " + s2[1] + " 分" : "接口已返回，请到腾讯视频会员中心确认");
    }
  } catch (e) {
    notify("腾讯视频签到", "签到失败", String(e).slice(0, 120));
  }
  done();
}

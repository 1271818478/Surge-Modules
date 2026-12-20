// 腾讯视频自动签到（Surge / Loon 通用，App 直接抓取版）
// 作者：Fabio 为 Marc 定制，2026-12-18
// 用法：1) 打开腾讯视频 App → 我的 → 点「视频VIP」进会员中心，收到「获取 Cookie 成功」；
//       2) 再用 Safari 无痕窗口打开 v.qq.com 登录同一账号，登录成功后再刷新一次页面（或点开任意视频），收到「续期凭据已获取」
//          （这一步抓网页 NewRefresh 凭据，vusession 只有约2小时寿命，靠它每天续期，缺了第二天必失效）。
//       两步都完成，之后每天 08:05 自动续期 + 签到。
// 原理：会员中心是 WebView，请求 vip.video.qq.com 时 Cookie 带全套登录凭据，拦截保存；
//       签到前用 refresh_token 调 Account/Refresh 换新 vusession（只有约 2 小时寿命）。

const VERSION = "v17";
const KEY_COOKIE = "tenvideo_cookie";
const KEY_UA = "tenvideo_ua";
const REFRESH_URL = "https://pbaccess.video.qq.com/trpc.anywhere_door.account.Account/Refresh?vplatform=5";
const CHECKIN_URL = "https://vip.video.qq.com/rpc/trpc.new_task_system.task_system.TaskSystem/CheckIn?rpc_data=%7B%7D";

// 三种登录方式字段名不同：QQ=vqq_*，微信=无前缀/v_t_*，手机号=v_*
const ALIAS = {
  vuid: ["vqq_vuserid", "v_vuserid", "vuserid"],
  session: ["vqq_vusession", "v_vusession", "vusession"],
  refresh: ["vqq_refresh_token", "v_vurefresh", "vurefresh", "refresh_token", "v_t_refresh_token"],
};

function read(key) {
  return typeof $persistentStore !== "undefined" ? $persistentStore.read(key) : null;
}
function write(value, key) {
  return typeof $persistentStore !== "undefined" ? $persistentStore.write(value, key) : false;
}
function notify(title, subtitle, body) {
  if (typeof $notification !== "undefined") $notification.post(title, subtitle || "", body || "");
  else console.log(title + " " + (subtitle || "") + " " + (body || ""));
}
function done(value) {
  if (typeof $done !== "undefined") $done(value || {});
}
function parseCookie(str) {
  const out = {};
  (str || "").split(";").forEach((part) => {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return out;
}
function buildCookie(obj) {
  return Object.keys(obj).filter((k) => obj[k]).map((k) => k + "=" + obj[k]).join("; ");
}
function pick(obj, kind) {
  for (const name of ALIAS[kind]) if (obj[name]) return { field: name, value: obj[name] };
  return { field: null, value: "" };
}
// 增量合并：新请求的非空字段覆盖旧值，空字段不删旧值（App 不同请求带的字段不一样）
function mergeCookie(oldStr, newStr) {
  const merged = parseCookie(oldStr);
  const incoming = parseCookie(newStr);
  Object.keys(incoming).forEach((k) => { if (incoming[k]) merged[k] = incoming[k]; });
  return buildCookie(merged);
}

// 手动开关：模块/插件设置里的「抓取Cookie」开关，关掉后不再抓取（默认开）
const ARG_OFF = typeof $argument !== "undefined" && $argument && /capture=(false|0|off)/i.test(String($argument));
const STORE_VAL = read("tenvideo_capture_on");
const CAPTURE_ON = !ARG_OFF && (STORE_VAL === null || STORE_VAL === undefined || STORE_VAL === "1");

const IS_PANEL = typeof $trigger !== "undefined";
if (IS_PANEL && $trigger !== "button") {
  done({ title: "腾讯视频签到", content: "点按钮立即签到 · 每天08:05自动", icon: "checkmark.seal.fill", "icon-color": "#07C160" });
} else if (IS_PANEL) {
  signIn(true);
}
// ---------- 抓 Cookie 模式（打开 App 进会员中心触发） ----------
if (!IS_PANEL && typeof $request !== "undefined" && $request && $request.url && /video\.qq\.com/.test($request.url)) {
  if (!CAPTURE_ON) { done({}); }
  else {
  const headers = $request.headers || {};
  const host = $request.url.split("/")[2] || "";
  if (/pbaccess|access/.test(host)) {
    console.log("[tenvideo] " + VERSION + " seen " + host + $request.url.split("?")[0].split(host)[1]);
    if (/auth_refresh/.test($request.url)) {
      const hadAuth = !!read("tenvideo_auth_refresh_url");
      write($request.url, "tenvideo_auth_refresh_url");
      if (!hadAuth) notify("腾讯视频签到", "续期凭据已获取", "auth_refresh 已保存，之后每天会自动续期签到");
      console.log("[tenvideo] " + VERSION + " saved auth_refresh url for replay");
    }
  }
  const cookie = headers["Cookie"] || headers["cookie"] || "";
  const ua = headers["User-Agent"] || headers["user-agent"] || "";
  // v15: 只保存已登录状态下页面自己发的 NewRefresh（请求 cookie 已含 vusession）。
  // 登录瞬间那次 NewRefresh 是登录票据换 session，body 一次性、cookie 半登录，replay 必报 1110001。
  if (/NewRefresh/.test($request.url) && $request.body) {
    const o = parseCookie(cookie);
    if (o.vqq_vusession || o.vusession || o.v_vusession) {
      write($request.body, "tenvideo_refresh_body");
      if (ua) write(ua, "tenvideo_refresh_ua");
      console.log("[tenvideo] " + VERSION + " saved NewRefresh body (post-login)");
      if (read("tenvideo_refresh_cookie")) notify("腾讯视频签到", "续期凭据已获取", "两步都完成了，手动运行一次脚本，日志出现 NewRefresh replay 成功即合格");
    } else {
      console.log("[tenvideo] " + VERSION + " skip NewRefresh body: pre-login request, login then refresh page");
      notify("腾讯视频签到", "还差一步", "登录成功后再刷新一次 v.qq.com 页面，抓已登录的续期凭据");
    }
  }
  // v16: refreshCookie 从登录后普通页面接口抓全套 cookie（HotRank 或任意 pbaccess 已登录请求，取更长的）
  if (cookie && /vqq_vusession=|v_vusession=|vusession=/.test(cookie) && (/HotRank/.test($request.url) || /pbaccess/.test(host))) {
    const oldRc = read("tenvideo_refresh_cookie") || "";
    if (cookie.length >= oldRc.length) {
      write(cookie, "tenvideo_refresh_cookie");
      console.log("[tenvideo] " + VERSION + " saved refresh cookie len=" + cookie.length + " from " + host);
      if (read("tenvideo_refresh_body")) notify("腾讯视频签到", "续期凭据已获取", "两步都完成了，手动运行一次脚本，日志出现 NewRefresh replay 成功即合格");
    }
  }
  // 续期响应收割：把滚动后的 vusession 收下来
  if (typeof $response !== "undefined" && $response && $response.body && /Refresh/.test($request.url)) {
    try {
      const d = JSON.parse($response.body); const data = d.data || d;
      if (data.vusession) {
        let merged2 = read(KEY_COOKIE) || cookie || "";
        const o = parseCookie(merged2);
        const sf = pick(o, "session").field || "vqq_vusession"; o[sf] = data.vusession;
        const nrt = data.vurefresh || data.refresh_token;
        if (nrt) { const rf = pick(o, "refresh").field || "vqq_refresh_token"; o[rf] = nrt; }
        write(buildCookie(o), KEY_COOKIE);
        console.log("[tenvideo] harvested renewed session from app");
      }
    } catch (e) {}
  }
  const obj = parseCookie(cookie);
  // v15: 网页/pbaccess 请求的 cookie 不 merge 进 App cookie，避免污染 session 和 UA
  const isAppHost = /^(vip|film|activity)\.video\.qq\.com$/.test(host);
  if (isAppHost && (pick(obj, "session").value || pick(obj, "refresh").value)) {
    const old = read(KEY_COOKIE) || "";
    const idBefore = pick(parseCookie(old), "vuid").value + "|" + pick(parseCookie(old), "refresh").value;
    const merged = mergeCookie(old, cookie);
    const idAfter = pick(parseCookie(merged), "vuid").value + "|" + pick(parseCookie(merged), "refresh").value;
    write(merged, KEY_COOKIE);
    if (ua) write(ua, KEY_UA);
    if (!old) notify("腾讯视频签到", "获取 Cookie 成功", "之后每天会自动签到，可手动运行一次脚本测试");
    else if (idBefore !== idAfter) notify("腾讯视频签到", "Cookie 已更新", "检测到账号或令牌变化，已保存新凭据");
    console.log("[tenvideo] " + VERSION + " captured from " + $request.url.split("/")[2] + ", merged length=" + merged.length);
  }
  done({});
  }
} else if (!IS_PANEL) {
  signIn();
}

function httpRequest(method, options) {
  return new Promise((resolve, reject) => {
    $httpClient[method](options, (error, response, data) => {
      if (error) reject(error);
      else resolve({ response: response || {}, data: data || "" });
    });
  });
}

async function signIn(panel) {
  let cookie = read(KEY_COOKIE);
  console.log("[tenvideo] " + VERSION + " 手动/定时运行，Cookie状态：" + (cookie ? "已有（长度" + cookie.length + "），开始签到" : "还没有，请先打开抓取开关进腾讯视频 App 会员中心"));
  if (!cookie) notify("腾讯视频签到", "还没有 Cookie", "打开抓取开关，进腾讯视频 App → 我的 → 视频VIP 会员中心");
  const ua = read(KEY_UA) || "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  if (!cookie) return done();
  try {
    // 1) 续期：refresh_token 换新 vusession
    let obj = parseCookie(cookie);
    const vuid = pick(obj, "vuid").value;
    const sess = pick(obj, "session").value;
    const rt = pick(obj, "refresh").value;
    console.log("[tenvideo] refresh fields: vuid=" + pick(obj,"vuid").field + " session=" + pick(obj,"session").field + " refresh=" + pick(obj,"refresh").field);
    let refreshed = false;
    if (vuid && sess && rt) {
      try {
        const r = await httpRequest("post", {
          url: REFRESH_URL,
          headers: { Cookie: cookie, "Content-Type": "application/json", Referer: "https://vip.video.qq.com/", "User-Agent": ua },
          body: JSON.stringify({ vuid: Number(vuid) || vuid, vusession: sess, vurefresh: rt }),
        });
        const d = JSON.parse(r.data || "{}");
        const data = d.data || d;
        const setCookie = (r.response.headers || {})["Set-Cookie"] || (r.response.headers || {})["set-cookie"] || "";
        if (setCookie) cookie = mergeCookie(cookie, setCookie.replace(/; (Path|Domain|Expires|Max-Age|HttpOnly|Secure)[^,]*/gi, ""));
        if (data.vusession) {
          obj = parseCookie(cookie);
          const sf = pick(obj, "session").field || "vqq_vusession";
          obj[sf] = data.vusession;
          const newRt = data.vurefresh || data.refresh_token;
          if (newRt) { const rf = pick(obj, "refresh").field || "vqq_refresh_token"; obj[rf] = newRt; }
          cookie = buildCookie(obj);
          write(cookie, KEY_COOKIE);
          refreshed = true;
          console.log("[tenvideo] session refreshed");
        } else {
          console.log("[tenvideo] refresh no session: " + r.data.slice(0, 200));
        }
      } catch (e) {
        console.log("[tenvideo] refresh failed: " + e);
      }
    } else {
      console.log("[tenvideo] missing refresh fields, fields=" + Object.keys(obj).filter(k=>/session|refresh|token|userid|openid|login/i.test(k)).join(","));
    }

    // 1a) 回放抓到的 auth_refresh 续期（旧网页续期接口）
    const authUrl = read("tenvideo_auth_refresh_url");
    if (!refreshed && authUrl) {
      try {
        const r = await httpRequest("get", {
          url: authUrl.replace(/_=\d+/, "_=" + Date.now()),
          headers: { Cookie: cookie, Referer: "https://v.qq.com/", "User-Agent": ua },
        });
        const m = /"vusession"\s*:\s*"([^"]+)"/.exec(r.data || "");
        const setCookie = (r.response.headers || {})["Set-Cookie"] || (r.response.headers || {})["set-cookie"] || "";
        const m2 = /vqq_vusession=([^;]+)/.exec(setCookie);
        const newSess = (m && m[1]) || (m2 && m2[1]);
        if (newSess) {
          obj = parseCookie(cookie);
          const sf = pick(obj, "session").field || "vqq_vusession"; obj[sf] = newSess;
          cookie = buildCookie(obj); write(cookie, KEY_COOKIE);
          refreshed = true;
          console.log("[tenvideo] session refreshed via auth_refresh replay");
        } else console.log("[tenvideo] auth_refresh replay no session: " + (r.data || "").slice(0, 200));
      } catch (e) { console.log("[tenvideo] auth_refresh replay failed: " + e); }
    }

    // 1b) Account/Refresh 失败时，回放抓到的 NewRefresh 请求续期
    const webBody = read("tenvideo_refresh_body");
    const webCookie = read("tenvideo_refresh_cookie");
    if (!refreshed && webBody && webCookie) {
      const wc = parseCookie(webCookie);
      let bodyType = "?"; try { bodyType = JSON.parse(webBody).type || "?"; } catch (e) {}
      console.log("[tenvideo] NewRefresh replay, bodyType=" + bodyType + " webCookie len=" + webCookie.length + " fields=" + Object.keys(wc).filter(k=>/session|refresh|token|userid|openid/i.test(k)).join(","));
      const attempts = [
        { name: "webCookie", cookie: webCookie, ct: "text/plain;charset=utf-8" },
        { name: "mergedCookie", cookie: mergeCookie(cookie, webCookie), ct: "text/plain;charset=utf-8" },
        { name: "webCookie-json", cookie: webCookie, ct: "application/json" },
      ];
      for (const at of attempts) {
        if (refreshed) break;
        try {
          const r = await httpRequest("post", {
            url: "https://pbaccess.video.qq.com/trpc.video_account_login.web_login_trpc.WebLoginTrpc/NewRefresh",
            headers: { Cookie: at.cookie, "Content-Type": at.ct, Accept: "application/json, text/plain, */*", Origin: "https://v.qq.com", Referer: "https://v.qq.com/", "User-Agent": read("tenvideo_refresh_ua") || ua },
            body: webBody,
          });
          const d = JSON.parse(r.data || "{}"); const data = d.data || d;
          const setCookie = (r.response.headers || {})["Set-Cookie"] || (r.response.headers || {})["set-cookie"] || "";
          if (setCookie) write(mergeCookie(webCookie, setCookie.replace(/; (Path|Domain|Expires|Max-Age|HttpOnly|Secure)[^,]*/gi, "")), "tenvideo_refresh_cookie");
          if (data.vusession) {
            obj = parseCookie(cookie);
            const sf = pick(obj, "session").field || "vqq_vusession"; obj[sf] = data.vusession;
            if (data.refresh_token) { const rf = pick(obj, "refresh").field || "vqq_refresh_token"; obj[rf] = data.refresh_token; }
            cookie = buildCookie(obj); write(cookie, KEY_COOKIE);
            refreshed = true;
            console.log("[tenvideo] session refreshed via NewRefresh replay (" + at.name + ")");
          } else console.log("[tenvideo] NewRefresh replay " + at.name + " no session: " + r.data.slice(0, 160));
        } catch (e) { console.log("[tenvideo] NewRefresh replay " + at.name + " failed: " + e); }
      }
    }

    // 2) 签到
    const r = await httpRequest("get", {
      url: CHECKIN_URL,
      headers: { Cookie: cookie, Referer: "https://vip.video.qq.com/", "User-Agent": ua },
    });
    const text = r.data;
    const status = r.response.status || r.response.statusCode || "?";
    console.log("[tenvideo] CheckIn status=" + status + " resp: " + text.slice(0, 300));
    const score = /check_in_score"\s*:\s*(\d+)/.exec(text);
    if (/has check|already|已签到|重复|-2002/.test(text)) notify("腾讯视频签到", "今天已签到", "");
    else if (score && Number(score[1]) > 0) notify("腾讯视频签到", "签到成功", "获得 " + score[1] + " V力值");
    else if (!text.trim() || /未登录|登录|auth|verify/i.test(text)) {
      if (!refreshed && !webBody && !authUrl) notify("腾讯视频签到", "签到失败：缺续期凭据", "用浏览器打开 v.qq.com 登录同一账号，切桌面版刷新，收到「续期凭据已获取」后再手动运行一次");
      else notify("腾讯视频签到", "登录已失效", "打开腾讯视频 App 进会员中心重新抓取，再用浏览器刷新 v.qq.com 补续期凭据");
    }
    else notify("腾讯视频签到", "签到完成", "接口已返回，请到会员中心确认（非 VIP 可能无奖励）");
  } catch (e) {
    notify("腾讯视频签到", "签到失败", String(e).slice(0, 120));
  }
  if (panel) done({ title: "腾讯视频签到", content: "已执行，看通知结果 · 每天08:05自动", icon: "checkmark.seal.fill", "icon-color": "#07C160" });
  else done();
}

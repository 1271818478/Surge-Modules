// 五站每日签到 v18 — HDHaven / RE0 / MADREEL / 帧影 / 聚影
// 抓取模式：手动在各站签到一次，脚本保存签到请求与最新 Cookie
// 定时模式：每天 00:05 重放签到请求（普通签到，抓到的是什么就重放什么）
const VERSION = "v18";
const SITES = [
  { key: "hdhaven", name: "HDHaven", hosts: ["hdhaven.com"] },
  { key: "re0", name: "RE0", hosts: ["re0.me", "www.re0.me", "api.re0.me"] },
  { key: "madreel", name: "MADREEL", hosts: ["m.dian115.com", "dian115.com"] },
  { key: "framehdr", name: "帧影", hosts: ["framehdr.com"] },
  { key: "jying", name: "聚影", hosts: ["www.jying.top", "jying.top"] },
];
const STORE = "fivesites_checkin_v1";
const isLoon = typeof $loon !== "undefined";
const notify = (t, s, b) => { try { $notification.post(t, s || "", b || ""); } catch (e) {} };
const done = (v) => { try { $done(v || {}); } catch (e) {} };
function load() { try { return JSON.parse($persistentStore.read(STORE) || "{}"); } catch (e) { return {}; } }
function save(o) { try { $persistentStore.write(JSON.stringify(o), STORE); } catch (e) {} }
function argVal(name, dflt) {
  try {
    if (typeof $argument === "object" && $argument !== null) {
      // Loon: argument 数组按顺序对应 [抓取总开关, 每站抓取...] 或 [每站签到...]
      const order = name === "抓取总开关" ? 0
        : name.startsWith("抓取_") ? 1 + ["HDHaven","RE0","MADREEL","帧影","聚影"].indexOf(name.slice(3))
        : ["HDHaven","RE0","MADREEL","帧影","聚影"].indexOf(name.slice(3));
      const v = Array.isArray($argument) ? $argument[order] : $argument[name];
      return v === undefined ? dflt : v === true || v === "true";
    }
    const a = typeof $argument === "string" ? $argument : "";
    const m = a.match(new RegExp(name + "=(true|false)"));
    return m ? m[1] === "true" : dflt;
  } catch (e) { return dflt; }
}
const CN = { hdhaven: "HDHaven", re0: "RE0", madreel: "MADREEL", framehdr: "帧影", jying: "聚影" };
function argCapture(siteKey) { return argVal("抓取总开关", true); }
function argEnabled(siteKey) { return argVal("签到_" + CN[siteKey], true); }
function siteOf(url) {
  try {
    const host = url.replace(/^https?:\/\//, "").split("/")[0].split(":")[0].toLowerCase();
    return SITES.find((s) => s.hosts.includes(host) || (s.key === "re0" && host.endsWith(".re0.me") && !/^(umami|analytics|stats|track)\./.test(host))) || null;
  } catch (e) { return null; }
}
function headerGet(headers, name) {
  if (!headers) return "";
  for (const k of Object.keys(headers)) if (k.toLowerCase() === name.toLowerCase()) return headers[k];
  return "";
}
function mergeCookie(oldC, newC) {
  const map = {};
  const put = (str) => (str || "").split(";").forEach((p) => {
    const i = p.indexOf("="); if (i > 0) map[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  put(oldC); put(newC);
  return Object.keys(map).map((k) => k + "=" + map[k]).join("; ");
}
const CHECKIN_RE = /(checkin|check-in|signin|sign-in|sign_in|daily|attendance|points\/sign|user\/sign)/i;
const GAMBLE_RE = /(luck|gamble|random|lottery|赌|运气|幸运)/i;

function capture() {
  const url = $request.url || "";
  const site = siteOf(url);
  if (!site || !argCapture(site.key)) return done({});
  const data = load();
  const rec = data[site.key] || {};
  const cookie = headerGet($request.headers, "Cookie");
  let changed = false;
  if (cookie && cookie.length > 20) {
    const merged = mergeCookie(rec.cookie || "", cookie);
    if (merged !== rec.cookie) { rec.cookie = merged; changed = true; }
  }
  const ua = headerGet($request.headers, "User-Agent");
  if (ua && ua !== rec.ua) { rec.ua = ua; changed = true; }
  const auth = headerGet($request.headers, "Authorization");
  if (auth && auth !== rec.auth) { rec.auth = auth; changed = true; }
  const method = ($request.method || "GET").toUpperCase();
  const extraHeaders = {};
  ["Referer","Origin","X-Requested-With","Content-Type","X-CSRF-Token","X-Csrf-Token","Next-Action","Next-Router-State-Tree","RSC","Next-Router-Prefetch"].forEach((h)=>{ const v=headerGet($request.headers,h); if(v) extraHeaders[h]=v; });
  const body = $request.body || "";
  console.log(`[fivesites ${VERSION}] seen ${site.name} ${method} ${url.split("?")[0]} cookieLen=${cookie.length} savedCookieLen=${(rec.cookie||"").length}` + (site.key === "re0" && method === "POST" ? " body=" + String(body).slice(0, 200) + " nextAction=" + (extraHeaders["Next-Action"] || "") : ""));
  let decodedBody = body; try { decodedBody = decodeURIComponent(body.replace(/\+/g, " ")); } catch (e) {}
  const pathOnly = url.split("?")[0];
  const explicitPath = /(checkin|check-in|signin|sign-in|sign_in|attendance)/i.test(pathOnly);
  const bodySays = /(签到|打卡|checkin|signin|daily.?sign)/i.test(decodedBody);
  // RE0 签到是同页弹窗（AJAX），不跳新页面，接口 URL/Body 可能不带签到关键词：
  // RE0 的 POST 只要不是登录/安全握手/验证码，就按签到请求抓取
  const re0Ok = site.key === "re0" && !/(login|auth|captcha|verify|security|handshake|token|password|\.js|\.css|\.png|\.jpg|\.svg|\.woff|favicon)/i.test(url + " " + decodedBody) && (method === "POST" || /(sign|check|daily|point|reward|bonus|account|user)/i.test(url));
  const looksCheckin = (explicitPath || bodySays || re0Ok) && !GAMBLE_RE.test(url + " " + decodedBody) && !/(stats|init|bonus|assets|\.js|\.css|calendar|history|list)/i.test(pathOnly);
  if (looksCheckin && (method === "POST" || explicitPath || site.key === "re0")) {
    const req = { url, method, body, headers: extraHeaders, ts: Date.now() };
    if (JSON.stringify(req) !== JSON.stringify(rec.req || {})) {
      rec.req = req; changed = true;
      console.log(`[fivesites ${VERSION}] captured checkin request for ${site.name}: ${method} ${url} bodyLen=${body.length} cookieLen=${(rec.cookie || "").length}`);
      notify("五站签到", site.name + " 签到请求已抓取", "之后每天 00:05 自动签到");
    }
  }
  if (cookie && !rec.notifiedCookie) { rec.notifiedCookie = 1; changed = true; notify("五站签到", site.name + " Cookie 已抓取", "手动签到一次抓签到请求后即可自动签到"); }
  if (changed) { data[site.key] = rec; save(data); }
  done({});
}

function httpReq(opts) {
  return new Promise((resolve) => {
    const cb = (err, resp, data) => resolve({ err, status: resp ? (resp.status || resp.statusCode) : 0, headers: resp ? (resp.headers || {}) : {}, body: data || "" });
    if (isLoon) {
      const o = { url: opts.url, headers: opts.headers, body: opts.body };
      if (opts.method === "POST") $httpClient.post(o, cb); else $httpClient.get(o, cb);
    } else {
      $httpClient[opts.method === "POST" ? "post" : "get"](opts, cb);
    }
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function signSite(site, rec) {
  if (!rec || !rec.req) {
    // 已知签到接口兜底：有 Cookie 就能直接重放，不必等手动抓取（帧影今天已签无法再抓）
    const FALLBACK = {
      framehdr: { url: "https://framehdr.com/api/checkin.php", method: "POST", body: "" },
      hdhaven: { url: "https://hdhaven.com/api/account/checkin", method: "POST", body: "" },
      madreel: { url: "https://m.dian115.com/api/portal/signin", method: "POST", body: "" },
      jying: { url: "https://www.jying.top/api/app/checkin/do/", method: "POST", body: "" },
    };
    if (rec && rec.cookie && FALLBACK[site.key]) rec = Object.assign({}, rec, { req: FALLBACK[site.key] });
    else return site.name + "：未抓取，请手动签到一次";
  }
  const headers = Object.assign({}, rec.req.headers || {}, { "User-Agent": rec.ua || "Mozilla/5.0", "Cookie": rec.cookie || "" });
  if (!headers["Referer"] && !headers["referer"]) { try { headers["Referer"] = new URL(rec.req.url).origin + "/"; } catch (e) {} }
  if (!headers["Origin"] && !headers["origin"] && rec.req.method === "POST") { try { headers["Origin"] = new URL(rec.req.url).origin; } catch (e) {} }
  if (rec.auth) headers["Authorization"] = rec.auth;
  if (rec.req.body && !headers["Content-Type"]) headers["Content-Type"] = rec.req.body.trim().startsWith("{") ? "application/json" : "application/x-www-form-urlencoded";
  // 先访问首页刷新会话 Cookie（HDHaven/MADREEL 网络环境变化时尤其需要）
  try {
    const warm = await httpReq({ url: new URL(rec.req.url).origin + "/", method: "GET", headers: { "User-Agent": headers["User-Agent"], "Cookie": headers["Cookie"] } });
    const sc = headerGet(warm.headers, "Set-Cookie");
    if (sc) headers["Cookie"] = mergeCookie(headers["Cookie"], sc.split(/,(?=[^;]+?=)/).map((x)=>x.split(";")[0]).join("; "));
    console.log(`[fivesites ${VERSION}] ${site.name} warmup status=${warm.status}`);
  } catch (e) {}
  let last = "";
  for (let i = 0; i < 4; i++) {
    const r = await httpReq({ url: rec.req.url, method: rec.req.method, headers, body: rec.req.body || undefined });
    const text = String(r.body || "").slice(0, 300);
    console.log(`[fivesites ${VERSION}] ${site.name} attempt ${i + 1} status=${r.status} body=${text.replace(/\s+/g, " ").slice(0, 160)}`);
    if (r.err) { last = "网络错误"; await sleep(3000); continue; }
    if (/SESSION_VERIFY_REQUIRED|人机验证|完成.*验证/.test(text)) return site.name + "：需人机验证，请手动打开该站完成验证并签到一次重新抓取";
    if (r.status === 401 || r.status === 403 || /未登录|请先登录|unauthor/i.test(text)) return site.name + "：登录已失效，请手动登录签到一次重新抓取";
    if (r.status === 404) return site.name + "：抓到的签到接口已失效(404)，请手动签到一次重新抓取";
    if (/已签到|已经签到|already/i.test(text)) return site.name + "：今日已签到";
    if (r.status >= 200 && r.status < 300) {
      if (/签到成功|success|\"code\"\s*:\s*0|\"status\"\s*:\s*\"ok\"/i.test(text)) {
        const m = text.match(/(\+?\d+)\s*(积分|经验|points)/i);
        return site.name + "：签到成功" + (m ? " +" + m[1].replace("+", "") : "");
      }
      return site.name + "：已请求但未确认成功，请手动核对今日是否已签";
    }
    last = "HTTP " + r.status;
    await sleep(3000);
  }
  return site.name + "：失败（" + last + "，已重试3次）";
}

async function cronRun() {
  const data = load();
  const lines = [];
  for (const site of SITES) {
    if (!argEnabled(site.key)) { lines.push(site.name + "：已关闭"); continue; }
    try { lines.push(await signSite(site, data[site.key])); }
    catch (e) { lines.push(site.name + "：失败（" + e.message + "）"); }
  }
  console.log(`[fivesites ${VERSION}] done:\n` + lines.join("\n"));
  notify("五站签到", "", lines.join("\n"));
  done({});
}

if (typeof $request !== "undefined" && $request && $request.url) capture();
else cronRun();

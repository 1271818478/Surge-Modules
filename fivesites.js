// 五站每日签到 v12 — HDHaven / RE0 / MADREEL / 帧影 / 聚影
// 抓取模式：手动在各站签到一次，脚本保存签到请求与最新 Cookie
// 定时模式：每天 00:05 重放签到请求（普通签到，抓到的是什么就重放什么）
const VERSION = "v12";
const SITES = [
  { key: "hdhaven", name: "HDHaven", hosts: ["hdhaven.com"] },
  { key: "re0", name: "RE0", hosts: ["re0.me"] },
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
    return SITES.find((s) => s.hosts.includes(host)) || null;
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
  const body = $request.body || "";
  console.log(`[fivesites ${VERSION}] seen ${site.name} ${method} ${url.split("?")[0]} cookieLen=${cookie.length} savedCookieLen=${(rec.cookie||"").length}`);
  const looksCheckin = (CHECKIN_RE.test(url) || /签到|打卡/.test(body) || (site.key === "re0" && method === "POST" && /\/manager\/account/.test(url))) && !GAMBLE_RE.test(url + " " + body) && !/(stats|init|bonus|assets|\.js|\.css|calendar|history|list)/i.test(url);
  if (looksCheckin && (method === "POST" || /checkin|signin/i.test(url))) {
    const req = { url, method, body, ts: Date.now() };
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
    const cb = (err, resp, data) => resolve({ err, status: resp ? (resp.status || resp.statusCode) : 0, body: data || "" });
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
  if (!rec || !rec.req) return site.name + "：未抓取，请手动签到一次";
  const headers = { "User-Agent": rec.ua || "Mozilla/5.0", "Cookie": rec.cookie || "" };
  if (rec.auth) headers["Authorization"] = rec.auth;
  if (rec.req.body) headers["Content-Type"] = rec.req.body.trim().startsWith("{") ? "application/json" : "application/x-www-form-urlencoded";
  let last = "";
  for (let i = 0; i < 4; i++) {
    const r = await httpReq({ url: rec.req.url, method: rec.req.method, headers, body: rec.req.body || undefined });
    const text = String(r.body || "").slice(0, 300);
    console.log(`[fivesites ${VERSION}] ${site.name} attempt ${i + 1} status=${r.status} body=${text.replace(/\s+/g, " ").slice(0, 160)}`);
    if (r.err) { last = "网络错误"; await sleep(3000); continue; }
    if (r.status === 401 || r.status === 403 || /登录|login|unauthor/i.test(text)) return site.name + "：登录已失效，请手动登录签到一次";
    if (/已签到|已经签到|already/i.test(text)) return site.name + "：今日已签到";
    if (r.status >= 200 && r.status < 300) {
      const m = text.match(/(\+?\d+)\s*(积分|经验|points)/i);
      return site.name + "：签到成功" + (m ? " +" + m[1].replace("+", "") : "");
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

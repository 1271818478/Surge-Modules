// 腾讯视频抓取开关面板（Surge Panel）
// 点一下面板按钮：开/关抓取 Cookie。状态保存在 persistentStore，抓取脚本会读取。
const KEY = "tenvideo_capture_on";
const KEY_COOKIE = "tenvideo_cookie";

let on = $persistentStore.read(KEY);
on = on === null || on === undefined ? true : on === "1";

if (typeof $trigger !== "undefined" && $trigger === "button") {
  on = !on;
  $persistentStore.write(on ? "1" : "0", KEY);
  $notification.post("腾讯视频签到", on ? "抓取已开启" : "抓取已关闭",
    on ? "进腾讯视频 App 会员中心即可抓取 Cookie" : "不再抓取，签到照常自动运行");
}

const hasCookie = !!$persistentStore.read(KEY_COOKIE);
$done({
  title: "腾讯视频抓取：" + (on ? "开" : "关"),
  content: (on ? "点按钮关闭抓取" : "点按钮开启抓取") + " · Cookie：" + (hasCookie ? "已保存" : "未抓取"),
  icon: on ? "record.circle.fill" : "record.circle",
  "icon-color": on ? "#FF3B30" : "#8E8E93",
});


/*
 * 九号出行每日签到
 * Surge / Loon 通用脚本
 *
 * 参数在 Surge / Loon 本地配置中填写
 */

const BASE = "https://cn-cbu-gateway.ninebot.com/portal/api/user-sign/v2";

const args = typeof $argument === "string" ? $argument : "";

function getArg(name) {
  const match = args.match(
    new RegExp("(?:^|&)" + name + "=([^&]*)", "i")
  );
  return match ? decodeURIComponent(match[1]) : "";
}

const deviceId = getArg("deviceId") || getArg("device_id");
const authorization = getArg("authorization");

function notify(title, message) {
  $notification.post(title, "", message);
  $done();
}

if (!deviceId || !authorization) {
  notify("九号签到失败", "请检查 deviceId 和 authorization 参数");
} else {
  const headers = {
    "Authorization": authorization,
    "Content-Type": "application/json",
    "Accept": "application/json"
  };

  const statusUrl = BASE + "/status?t=" + Date.now();

  $httpClient.get({
    url: statusUrl,
    headers: headers
  }, (error, response, data) => {

    if (error) {
      return notify("九号签到失败", String(error));
    }

    let result;

    try {
      result = JSON.parse(data);
    } catch (e) {
      return notify("九号签到失败", "服务器返回数据无法解析");
    }

    if (result.code !== 0) {
      return notify("九号签到失败", result.message || "状态查询失败");
    }

    if (result.data && result.data.currentSignStatus === 1) {
      return notify("九号出行", "今天已经签到");
    }

    $httpClient.post({
      url: BASE + "/sign",
      headers: headers,
      body: JSON.stringify({
        deviceId: deviceId
      })
    }, (postError, postResponse, postData) => {

      if (postError) {
        return notify("九号签到失败", String(postError));
      }

      let signResult;

      try {
        signResult = JSON.parse(postData);
      } catch (e) {
        return notify("九号签到失败", "签到返回数据无法解析");
      }

      if (signResult.code !== 0) {
        return notify("九号签到失败", signResult.message || "签到失败");
      }

      notify("九号出行", "签到请求已提交，请打开 App 核实");
    });
  });
}

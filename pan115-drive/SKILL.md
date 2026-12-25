---
name: pan115-drive
description: 115 网盘管理（Muse 自写，基于 p115client）：扫码登录、浏览、搜索、转存分享、离线下载、移动/复制/重命名、直链。删除类操作默认锁定，须 Marc 明确确认。
---

# 115 网盘 Skill

运行：`~/workspace/custom-skills/pan115-drive/.venv/bin/python ~/workspace/custom-skills/pan115-drive/scripts/pan115.py <命令>`

- `login`：生成二维码到 state 目录并等待扫码（TV 端登录，不挤占手机/网页）。把二维码图片发给 Marc 扫，每次新生成，不复用旧码。
- `whoami` / `ls [cid]` / `search 关键词` / `mkdir 名字 --pid` / `rename fid 新名` / `move fid... --pid` / `copy fid... --pid`
- `share-save 分享链接 --pid 目标目录`：转存 115 分享。
- `offline-add 磁力/链接...` / `offline-list`：离线下载。
- `url pickcode`：下载直链。
- `delete` / `offline-del`：默认锁定，只有 Marc 明确说删才加 `--yes-i-mean-it`。

规矩：cookies 只存 `~/workspace/custom-skills/pan115-drive-state/cookies.txt`（600），不外发、不写进记忆。转存影视前先报标题/集数/画质/字幕给 Marc 确认；整理命名格式同光鸭：`名字 (年份) {tmdbid=xxxx}`。

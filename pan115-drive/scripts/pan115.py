#!/usr/bin/env python3
"""115 网盘 Skill CLI（Muse 自写，基于 p115client）。
cookies 只存本机 state 目录（600 权限），不外发。删除类操作必须带 --yes-i-mean-it。
"""
import argparse, json, os, sys, time
from pathlib import Path
from p115client import P115Client

STATE = Path.home() / "workspace/custom-skills/pan115-drive-state"
COOKIE_FILE = STATE / "cookies.txt"
APP = "android"  # 安卓端登录位（Marc 未用），不挤手机/电视/小程序

def client():
    if not COOKIE_FILE.exists():
        sys.exit("未登录：先运行 login")
    return P115Client(COOKIE_FILE.read_text().strip(), app=APP)

def out(d):
    print(json.dumps(d, ensure_ascii=False, default=str)[:8000])

def cmd_login(a):
    STATE.mkdir(parents=True, exist_ok=True)
    tok = P115Client.login_qrcode_token("web")
    data = tok["data"]
    qr = STATE / "login-qr.png"
    import qrcode as _qr
    _qr.make(f"https://yun.115.com/scan/dg-{data['uid']}").save(qr)
    print(f"QR_PATH {qr}", flush=True)
    deadline = time.time() + 300
    while time.time() < deadline:
        st = P115Client.login_qrcode_scan_status(data)
        status = (st.get("data") or {}).get("status", 0)
        print(f"STATUS {status}", flush=True)
        if status == 2:  # 已确认
            res = P115Client.login_qrcode_scan_result(data["uid"], APP)
            cookies = (res.get("data") or {}).get("cookie") or {}
            if not cookies:
                sys.exit(f"登录结果无 cookie: {res}")
            s = "; ".join(f"{k}={v}" for k, v in cookies.items())
            COOKIE_FILE.write_text(s)
            os.chmod(COOKIE_FILE, 0o600)
            print("LOGIN_OK", flush=True)
            return
        if status in (-1, -2):
            sys.exit("二维码已过期或被取消，请重新 login")
        time.sleep(2)
    sys.exit("等待扫码超时")

def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("login")
    sub.add_parser("whoami")
    q = sub.add_parser("ls"); q.add_argument("cid", nargs="?", default="0"); q.add_argument("--limit", type=int, default=100)
    q = sub.add_parser("search"); q.add_argument("keyword")
    q = sub.add_parser("mkdir"); q.add_argument("name"); q.add_argument("--pid", default="0")
    q = sub.add_parser("rename"); q.add_argument("fid"); q.add_argument("new_name")
    q = sub.add_parser("move"); q.add_argument("fid", nargs="+"); q.add_argument("--pid", required=True)
    q = sub.add_parser("copy"); q.add_argument("fid", nargs="+"); q.add_argument("--pid", required=True)
    q = sub.add_parser("delete"); q.add_argument("fid", nargs="+"); q.add_argument("--yes-i-mean-it", action="store_true")
    q = sub.add_parser("share-save"); q.add_argument("url"); q.add_argument("--pid", default="0"); q.add_argument("--code", default="")
    q = sub.add_parser("share-list")
    q = sub.add_parser("offline-add"); q.add_argument("url", nargs="+")
    sub.add_parser("offline-list")
    q = sub.add_parser("offline-del"); q.add_argument("hash", nargs="+"); q.add_argument("--yes-i-mean-it", action="store_true")
    q = sub.add_parser("url"); q.add_argument("pickcode")
    a = p.parse_args()
    if a.cmd == "login":
        return cmd_login(a)
    c = client()
    if a.cmd == "whoami": out(c.user_info())
    elif a.cmd == "ls": out(c.fs_files({"cid": a.cid, "limit": a.limit, "show_dir": 1}))
    elif a.cmd == "search": out(c.fs_search(a.keyword))
    elif a.cmd == "mkdir": out(c.fs_mkdir(a.name, pid=a.pid))
    elif a.cmd == "rename": out(c.fs_rename((a.fid, a.new_name)))
    elif a.cmd == "move": out(c.fs_move(a.fid, pid=a.pid))
    elif a.cmd == "copy": out(c.fs_copy(a.fid, pid=a.pid))
    elif a.cmd == "delete":
        if not a.yes_i_mean_it: sys.exit("删除被锁：确认后加 --yes-i-mean-it")
        out(c.fs_delete(a.fid))
    elif a.cmd == "share-save":
        payload = {"cid": a.pid}
        out(c.share_receive(payload, share_url=a.url))
    elif a.cmd == "share-list": out(c.share_list())
    elif a.cmd == "offline-add": out(c.clouddownload_task_add_urls(a.url))
    elif a.cmd == "offline-list": out(c.clouddownload_task_list(1))
    elif a.cmd == "offline-del":
        if not a.yes_i_mean_it: sys.exit("删除被锁：确认后加 --yes-i-mean-it")
        out(c.clouddownload_task_del(a.hash))
    elif a.cmd == "url": print(c.download_url(a.pickcode))

if __name__ == "__main__":
    main()

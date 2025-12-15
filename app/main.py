import asyncio
from flask import Flask, jsonify, redirect, render_template, request, url_for

from .download_manager import DEFAULT_CHUNK, DEFAULT_WORKERS, DownloadManager
from .storage import append_log, get_logs, list_accounts, upsert_account
from .telethon_client import login, request_code

app = Flask(__name__)
manager = DownloadManager()


def ensure_loop() -> asyncio.AbstractEventLoop:
    try:
        return asyncio.get_event_loop()
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        return loop


@app.route("/")
def index():
    return render_template(
        "index.html",
        accounts=list_accounts(),
        tasks=manager.load_tasks(),
        logs=get_logs(),
        defaults={"workers": DEFAULT_WORKERS, "chunk": DEFAULT_CHUNK},
    )


@app.route("/accounts", methods=["POST"])
def create_account():
    payload = request.form
    account_id = payload.get("account_id")
    api_id = int(payload.get("api_id"))
    api_hash = payload.get("api_hash")
    phone = payload.get("phone")
    upsert_account(
        account_id,
        {"account_id": account_id, "api_id": api_id, "api_hash": api_hash, "phone": phone},
    )
    append_log(f"[账户] 已保存 {account_id}")
    return redirect(url_for("index"))


@app.route("/accounts/code", methods=["POST"])
def send_code():
    payload = request.form
    account_id = payload.get("account_id")
    account = list_accounts().get(account_id)
    if not account:
        return ("账户不存在", 400)
    ensure_loop().run_until_complete(
        request_code(account_id, account["api_id"], account["api_hash"], account["phone"])
    )
    append_log(f"[账户] 已申请验证码: {account_id}")
    return redirect(url_for("index"))


@app.route("/accounts/login", methods=["POST"])
def do_login():
    payload = request.form
    account_id = payload.get("account_id")
    code = payload.get("code")
    password = payload.get("password")
    account = list_accounts().get(account_id)
    if not account:
        return ("账户不存在", 400)
    ensure_loop().run_until_complete(
        login(account_id, account["api_id"], account["api_hash"], account["phone"], code, password or None)
    )
    append_log(f"[账户] 登录成功: {account_id}")
    return redirect(url_for("index"))


@app.route("/tasks", methods=["POST"])
def create_task():
    payload = request.form
    account_id = payload.get("account_id")
    account = list_accounts().get(account_id)
    if not account:
        return ("账户不存在", 400)
    threads = int(payload.get("threads") or DEFAULT_WORKERS)
    target_dir = payload.get("target_dir") or "downloads"
    links = [link.strip() for link in payload.get("links", "").splitlines() if link.strip()]
    for link in links:
        manager.add_task(account_id, account["api_id"], account["api_hash"], link, target_dir, threads)
    return redirect(url_for("index"))


@app.route("/tasks/actions", methods=["POST"])
def task_actions():
    action = request.form.get("action")
    if action == "restart":
        manager.restart_failed()
    elif action == "pause":
        manager.pause_all()
    elif action == "clear":
        manager.clear()
    append_log(f"[任务] {action} 已执行")
    return redirect(url_for("index"))


@app.route("/status")
def status():
    return jsonify({"tasks": manager.load_tasks(), "logs": get_logs()})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000, debug=True)

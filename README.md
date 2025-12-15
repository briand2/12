# Telegram 文件下载器

使用 Flask + Telethon 的轻量级 Web 界面，可在 VPS 上创建账户、登录并发起多线程下载 Telegram 文件，支持断点续传、统一目录管理和任务日志。

## 功能概览
- 账户管理：保存 `api_id/api_hash/手机号`，一键申请验证码并登录。
- 任务创建：选择账户，填写多个文件直链或分享链接，指定线程数与保存目录。
- 任务面板：左侧实时展示文件名、目标目录、进度、速度与状态；右侧展示日志。
- 批量控制：重新开始失败/暂停任务、全部暂停、清理全部任务。
- 下载配置：默认 `workers=8`、`chunk=1MB`，断线可续传同一文件。

## 快速开始（全新 VPS）
1. 安装依赖（需 Python 3.10+）
   ```bash
   sudo apt update && sudo apt install -y python3-venv
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

2. 配置运行
   ```bash
   export FLASK_APP=app.main
   flask run --host=0.0.0.0 --port=8000
   ```
   也可直接 `python -m app.main` 运行调试模式。

3. 打开浏览器访问 `http://<服务器IP>:8000`：
   - 填写账户 ID、`api_id`、`api_hash` 与手机号，保存账户。
   - 点击“申请验证码”，在 Telegram 接收后填写验证码（如有二步验证则同时填密码）并登录。
   - 在“创建下载任务”粘贴分享链接（每行一个），选择线程数与保存目录，提交后任务会自动进入下载。

4. 管理任务
   - 侧栏实时显示每个任务的进度和速度。
   - 使用操作按钮可重新开始失败/暂停的任务、暂停全部或清空队列。
   - 日志区域会记录准备、开始、完成、失败等事件，方便排查。

## 链接格式提示
- 支持 `https://t.me/<channel>/<msg_id>` 或 `https://t.me/<channel>/<msg_id>?single` 等常见分享格式。
- 内链 `https://t.me/s/` 会自动转为常规形式。

## 目录结构
```
app/
  main.py             # Flask 入口与路由
  download_manager.py # 任务与下载调度、断点续传
  storage.py          # JSON 持久化任务/账户/日志
  telethon_client.py  # 账户验证码、登录与会话管理
  templates/index.html
  static/style.css
```

## 注意
- Telethon 会在 `app/data/sessions/` 下生成会话文件，确保磁盘可写。
- 如需后台运行，可使用 `nohup flask run ... &` 或结合 systemd/supervisor。

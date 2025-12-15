import asyncio
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Dict, Optional

from telethon import functions

from .storage import append_log, get_tasks, replace_tasks, update_task
from .telethon_client import TelegramSession

DEFAULT_WORKERS = 8
DEFAULT_CHUNK = 1024 * 1024  # 1 MB


class DownloadManager:
    def __init__(self):
        self.executor = ThreadPoolExecutor(max_workers=DEFAULT_WORKERS)
        self.active_futures: Dict[str, asyncio.Future] = {}

    def load_tasks(self) -> Dict[str, Dict]:
        return get_tasks()

    def add_task(
        self,
        account_id: str,
        api_id: int,
        api_hash: str,
        link: str,
        target_dir: str,
        threads: int,
    ) -> str:
        task_id = str(uuid.uuid4())
        path = Path(target_dir)
        path.mkdir(parents=True, exist_ok=True)
        payload = {
            "id": task_id,
            "account_id": account_id,
            "api_id": api_id,
            "api_hash": api_hash,
            "link": link,
            "target_dir": str(path),
            "threads": threads or DEFAULT_WORKERS,
            "status": "等待中",
            "progress": 0.0,
            "speed": 0.0,
            "file_name": "",
        }
        update_task(task_id, payload)
        append_log(f"[准备] {link} -> {path}")
        self._start_task(payload)
        return task_id

    def _start_task(self, task: Dict) -> None:
        future = self.executor.submit(self._run_download, task)
        self.active_futures[task["id"]] = future

    def restart_failed(self):
        tasks = self.load_tasks()
        for task in tasks.values():
            if task.get("status") in {"失败", "已暂停"}:
                task.update({"status": "等待中", "progress": 0.0, "speed": 0.0})
                update_task(task["id"], task)
                self._start_task(task)

    def pause_all(self):
        tasks = self.load_tasks()
        for task in tasks.values():
            task["status"] = "已暂停"
        replace_tasks(tasks)

    def clear(self):
        replace_tasks({})

    def _run_download(self, task: Dict):
        account_id = task["account_id"]
        api_id = task["api_id"]
        api_hash = task["api_hash"]
        link = task["link"]
        target_dir = Path(task["target_dir"])
        threads = task.get("threads") or DEFAULT_WORKERS

        session = TelegramSession(account_id, api_id, api_hash)
        append_log(f"[开始] {link}")

        async def worker():
            async with session.create_client() as client:
                message = await resolve_message(client, link)
                if not message:
                    raise ValueError("无法解析链接")
                name = suggest_filename(message)
                target_dir.mkdir(parents=True, exist_ok=True)
                destination = target_dir / name

                existing = destination.stat().st_size if destination.exists() else 0
                total = message.file.size if getattr(message, "file", None) else None

                def progress(bytes_downloaded: int, total_bytes: Optional[int]):
                    now = time.time()
                    elapsed = max(now - start_time, 0.1)
                    update_task(
                        task["id"],
                        {
                            "status": "下载中",
                            "progress": round(bytes_downloaded / (total_bytes or 1) * 100, 2),
                            "speed": round(bytes_downloaded / elapsed / 1024, 2),
                            "file_name": name,
                        },
                    )

                start_time = time.time()
                try:
                    await client.download_file(
                        message.media,
                        file=str(destination),
                        part_size_kb=DEFAULT_CHUNK // 1024,
                        progress_callback=progress,
                        offset=existing,
                        request_size=threads,
                    )
                    update_task(
                        task["id"],
                        {
                            "status": "完成",
                            "progress": 100.0,
                            "speed": 0.0,
                            "file_name": name,
                        },
                    )
                    append_log(f"[完成] {name} -> {destination}")
                except Exception as exc:  # noqa: BLE001
                    append_log(f"[失败] {name or link}: {exc}")
                    update_task(task["id"], {"status": "失败", "speed": 0.0})

        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop.run_until_complete(worker())
        loop.close()


def suggest_filename(message) -> str:
    if getattr(message, "file", None) and message.file.name:
        return message.file.name
    if getattr(message, "message", None):
        return f"tg_{message.id}.bin"
    return "tg_file.bin"


async def resolve_message(client, link: str):
    if "/s/" in link:
        link = link.replace("/s/", "/")
    if link.startswith("https://t.me/"):
        parts = link.split("/")
        if len(parts) >= 5:
            entity = "/".join(parts[3:-1])
            msg_id = int(parts[-1])
            try:
                channel = await client.get_entity(entity)
                result = await client(functions.messages.GetMessagesRequest(id=[msg_id]))
                for msg in result.messages:
                    if msg.id == msg_id:
                        return msg
            except Exception:  # noqa: BLE001
                return None
    return None

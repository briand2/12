import json
import threading
from pathlib import Path
from typing import Dict, List

DATA_PATH = Path(__file__).resolve().parent / "data" / "state.json"
LOCK = threading.Lock()


def _default_state() -> Dict:
    return {
        "accounts": {},
        "tasks": {},
        "logs": [],
    }


def _load_state() -> Dict:
    if DATA_PATH.exists():
        with DATA_PATH.open("r", encoding="utf-8") as f:
            return json.load(f)
    return _default_state()


def _save_state(state: Dict) -> None:
    DATA_PATH.parent.mkdir(parents=True, exist_ok=True)
    with DATA_PATH.open("w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)


def list_accounts() -> Dict:
    with LOCK:
        return _load_state()["accounts"]


def upsert_account(account_id: str, payload: Dict) -> None:
    with LOCK:
        state = _load_state()
        state["accounts"][account_id] = payload
        _save_state(state)


def update_task(task_id: str, payload: Dict) -> None:
    with LOCK:
        state = _load_state()
        if task_id not in state["tasks"]:
            state["tasks"][task_id] = payload
        else:
            state["tasks"][task_id].update(payload)
        _save_state(state)


def get_tasks() -> Dict:
    with LOCK:
        return _load_state()["tasks"]


def replace_tasks(tasks: Dict) -> None:
    with LOCK:
        state = _load_state()
        state["tasks"] = tasks
        _save_state(state)


def append_log(entry: str) -> None:
    with LOCK:
        state = _load_state()
        state["logs"].append(entry)
        state["logs"] = state["logs"][-400:]
        _save_state(state)


def get_logs() -> List[str]:
    with LOCK:
        return _load_state()["logs"]

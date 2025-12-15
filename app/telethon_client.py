import asyncio
from pathlib import Path
from typing import Optional

from telethon import TelegramClient
from telethon.errors import SessionPasswordNeededError

SESSIONS_DIR = Path(__file__).resolve().parent / "data" / "sessions"
SESSIONS_DIR.mkdir(parents=True, exist_ok=True)


class TelegramSession:
    def __init__(self, account_id: str, api_id: int, api_hash: str):
        self.account_id = account_id
        self.api_id = api_id
        self.api_hash = api_hash
        self.session_path = SESSIONS_DIR / f"{account_id}.session"

    def create_client(self) -> TelegramClient:
        return TelegramClient(str(self.session_path), self.api_id, self.api_hash)


async def request_code(account_id: str, api_id: int, api_hash: str, phone: str) -> str:
    session = TelegramSession(account_id, api_id, api_hash)
    async with session.create_client() as client:
        return await client.send_code_request(phone)


async def login(account_id: str, api_id: int, api_hash: str, phone: str, code: str, password: Optional[str] = None) -> None:
    session = TelegramSession(account_id, api_id, api_hash)
    async with session.create_client() as client:
        try:
            await client.sign_in(phone=phone, code=code)
        except SessionPasswordNeededError:
            if not password:
                raise
            await client.sign_in(password=password)


def run_async(coro):
    return asyncio.get_event_loop().run_until_complete(coro)

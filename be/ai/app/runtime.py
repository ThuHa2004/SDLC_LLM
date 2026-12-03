"""Cấu hình lúc chạy do admin chỉnh trên Studio (Cấu hình hệ thống).

Đọc từ data-service (/internal/settings), cache 15 giây. data-service không trả lời thì dùng
giá trị trong config.py (.env) để hệ thống vẫn chạy được.
"""
import threading
import time

import requests

from . import config

_TTL = 15
_lock = threading.Lock()
_cache: dict = {}
_at = 0.0

_FALLBACK = {
    "ai.base_url": lambda: config.DEEPSEEK_BASE_URL,
    "ai.model": lambda: config.DEEPSEEK_MODEL,
    "ai.api_key": lambda: config.DEEPSEEK_API_KEY,
    "ai.timeout_sec": lambda: config.LLM_TIMEOUT,
    "pipeline.max_fix_rounds": lambda: config.MAX_FIX_ROUNDS,
    "pipeline.max_files_per_run": lambda: config.MAX_FILES_PER_RUN,
    "qa.browser_enabled": lambda: True,
}


def _load() -> dict:
    global _cache, _at
    with _lock:
        if time.time() - _at < _TTL:
            return _cache
        try:
            r = requests.get(f"{config.DATA_SERVICE_URL}/internal/settings",
                             headers={"x-internal-token": config.INTERNAL_TOKEN}, timeout=5)
            r.raise_for_status()
            data = r.json().get("data") or {}
            if isinstance(data, dict):
                _cache, _at = data, time.time()
        except Exception as e:  # noqa: BLE001 - mất kết nối: giữ cache cũ / dùng .env
            print(f"[runtime] Không đọc được cấu hình từ data-service: {type(e).__name__}")
            _at = time.time() - _TTL + 3     # thử lại sau 3 giây, không gọi dồn dập
        return _cache


def get(key: str):
    v = _load().get(key)
    if v is None or v == "":
        f = _FALLBACK.get(key)
        return f() if f else None
    return v


def get_int(key: str) -> int:
    try:
        return int(get(key))
    except (TypeError, ValueError):
        return int(_FALLBACK[key]())

"""Wrapper gọi DeepSeek (OpenAI-compatible): retry, timeout, JSON mode + kiểm schema."""
import json
import re
import time
from typing import List, Type, TypeVar

from openai import OpenAI
from pydantic import BaseModel, ValidationError

from . import runtime

T = TypeVar("T", bound=BaseModel)
_client = None
_client_sig = None


def client() -> OpenAI:
    """Client theo cấu hình admin đang lưu (đổi API key / base URL / timeout không cần khởi động lại)."""
    global _client, _client_sig
    key = runtime.get("ai.api_key")
    base = runtime.get("ai.base_url")
    timeout = runtime.get_int("ai.timeout_sec")
    if not key:
        raise RuntimeError("Chưa cấu hình API key cho mô hình AI (Admin > Cấu hình hệ thống hoặc file .env)")
    sig = (key, base, timeout)
    if _client is None or sig != _client_sig:
        _client, _client_sig = OpenAI(api_key=key, base_url=base, timeout=timeout), sig
    return _client


def test_connection(base_url: str, model: str, api_key: str, timeout: int = 60) -> dict:
    """Gọi thử 1 câu rất ngắn. Không bao giờ trả API key trong thông báo lỗi."""
    t0 = time.time()
    try:
        c = OpenAI(api_key=api_key, base_url=base_url, timeout=min(int(timeout or 60), 60), max_retries=0)
        r = c.chat.completions.create(model=model, max_tokens=5, temperature=0,
                                      messages=[{"role": "user", "content": "Trả lời đúng một từ: OK"}])
        return {"ok": True, "model": r.model or model, "latency_ms": int((time.time() - t0) * 1000),
                "reply": (r.choices[0].message.content or "")[:40]}
    except Exception as e:  # noqa: BLE001
        msg = str(e).replace(api_key, "***") if api_key else str(e)
        return {"ok": False, "model": model, "latency_ms": int((time.time() - t0) * 1000),
                "error": f"{type(e).__name__}: {msg[:300]}"}


def chat(messages: List[dict], json_mode: bool = False, temperature: float = 0.3, max_tokens: int = 4096) -> str:
    """Gọi LLM, tự retry khi lỗi mạng / rate limit."""
    kwargs = dict(model=runtime.get("ai.model"), messages=messages, temperature=temperature, max_tokens=max_tokens)
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}
    last = None
    for attempt in range(3):
        try:
            r = client().chat.completions.create(**kwargs)
            return r.choices[0].message.content or ""
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"Gọi mô hình AI thất bại: {last}")


def _loads(text: str) -> dict:
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1).strip()
    return json.loads(text)


def chat_json(messages: List[dict], model: Type[T], retries: int = 2, temperature: float = 0.3, max_tokens: int = 4096) -> T:
    """JSON mode + pydantic. Sai schema -> nói rõ lỗi và yêu cầu làm lại (chưa cho đi tiếp)."""
    msgs = list(messages)
    err = None
    for _ in range(retries + 1):
        raw = chat(msgs, json_mode=True, temperature=temperature, max_tokens=max_tokens)
        try:
            return model.model_validate(_loads(raw))
        except (json.JSONDecodeError, ValidationError) as e:
            err = e
            msgs = list(messages) + [
                {"role": "assistant", "content": raw[:3000]},
                {"role": "user", "content": f"Output KHÔNG hợp lệ schema/JSON: {str(e)[:600]}\nHãy trả lại JSON hợp lệ đúng schema, không giải thích."},
            ]
    raise RuntimeError(f"LLM trả JSON sai schema sau nhiều lần thử: {err}")

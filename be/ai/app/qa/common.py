"""Phần dùng chung cho bộ kiểm thử chức năng: ghi kết quả, gọi HTTP, đọc payload linh hoạt.

Quy ước dữ liệu kiểm thử (để data-service dọn sạch sau khi test, chủ shop không thấy):
  - tài khoản test:  qa-<token>-<n>@autotest.local
  - sản phẩm/danh mục test: tên bắt đầu bằng "[AUTOTEST]"
"""
import os
import re
import secrets
import socket
import struct
import time
from typing import Any, List, Optional

import requests

from ..schemas import TestCase

TEST_EMAIL_DOMAIN = "autotest.local"
TEST_MARK = "[AUTOTEST]"
_RETRY_STATUS = {502, 503, 504}


def gateway_ip() -> str:
    """Docker bridge gateway nhìn từ container AI (web con mở cổng trên host)."""
    with open("/proc/net/route", encoding="utf-8") as f:
        next(f)
        for line in f:
            cols = line.split()
            if len(cols) > 2 and cols[1] == "00000000":
                return socket.inet_ntoa(struct.pack("<L", int(cols[2], 16)))
    raise RuntimeError("Không xác định được Docker gateway")


def preview_base(port: int) -> str:
    host = os.getenv("PREVIEW_TEST_HOST", "").strip() or gateway_ip()
    return f"http://{host}:{port}"


class Recorder:
    """Gom kết quả các ca kiểm thử theo thứ tự chạy."""

    def __init__(self):
        self.cases: List[TestCase] = []
        self.log: List[str] = []

    def add(self, id: str, group: str, name: str, status: str, detail: str = "", file: str = "",
            blocking: bool = True) -> bool:
        self.cases.append(TestCase(id=id, group=group, name=name, status=status,
                                   detail=str(detail)[:900], file=file, blocking=blocking))
        self.log.append(f"{status.upper():4} [{id}] {name}" + (f" -> {detail}"[:400] if detail and status != "pass" else ""))
        return status == "pass"

    def ok(self, id, group, name, detail=""):
        return self.add(id, group, name, "pass", detail)

    def fail(self, id, group, name, detail, file="", blocking=True):
        return self.add(id, group, name, "fail", detail, file, blocking)

    def warn(self, id, group, name, detail, file=""):
        return self.add(id, group, name, "warn", detail, file, blocking=False)

    def skip(self, id, group, name, detail=""):
        return self.add(id, group, name, "skip", detail, blocking=False)

    def check(self, cond: bool, id, group, name, detail="", file="", blocking=True) -> bool:
        return self.ok(id, group, name) if cond else self.fail(id, group, name, detail, file, blocking)


class Http:
    """requests.Session gắn sẵn base URL + token; không ném lỗi theo status (test tự quyết)."""

    def __init__(self, base: str, token: Optional[str] = None, timeout: int = 15):
        self.base = base.rstrip("/")
        self.s = requests.Session()
        self.timeout = timeout
        self.token = token
        if token:
            self.s.headers["Authorization"] = f"Bearer {token}"

    def call(self, method: str, path: str, retries: int = 2, **kw) -> requests.Response:
        last = None
        for i in range(retries + 1):
            try:
                r = self.s.request(method, self.base + path, timeout=self.timeout, **kw)
                if r.status_code not in _RETRY_STATUS or i == retries:
                    return r
            except requests.RequestException as e:
                last = e
                if i == retries:
                    raise
            time.sleep(2)
        raise last  # pragma: no cover

    def get(self, path, **kw):
        return self.call("GET", path, **kw)

    def post(self, path, json=None, **kw):
        return self.call("POST", path, json=json, **kw)

    def put(self, path, json=None, **kw):
        return self.call("PUT", path, json=json, **kw)

    def delete(self, path, **kw):
        return self.call("DELETE", path, **kw)


def body(r: requests.Response) -> Any:
    try:
        return r.json()
    except ValueError:
        return None


def unwrap(payload: Any, keys=("data", "items", "products", "categories", "orders", "rows", "results", "cart")) -> Any:
    """API do AI sửa có thể bọc kết quả trong {data: ...}; bóc ra phần chính."""
    cur = payload
    for _ in range(3):
        if isinstance(cur, dict):
            nxt = next((cur[k] for k in keys if k in cur and isinstance(cur[k], (list, dict))), None)
            if nxt is None:
                break
            cur = nxt
        else:
            break
    return cur


def as_list(payload: Any) -> list:
    v = unwrap(payload)
    return v if isinstance(v, list) else []


def find_token(payload: Any) -> Optional[str]:
    if isinstance(payload, dict):
        for k in ("token", "access_token", "accessToken"):
            if isinstance(payload.get(k), str):
                return payload[k]
        for v in payload.values():
            t = find_token(v) if isinstance(v, dict) else None
            if t:
                return t
    return None


def find_id(payload: Any) -> Optional[int]:
    v = unwrap(payload, keys=("data", "order", "product", "category", "item"))
    if isinstance(v, dict):
        for k in ("id", "insertId", "order_id", "orderId"):
            if v.get(k) is not None:
                try:
                    return int(v[k])
                except (TypeError, ValueError):
                    return None
    return None


def short(r: requests.Response) -> str:
    return f"HTTP {r.status_code}: {r.text[:240]}"


def route_missing(r: requests.Response) -> bool:
    """Express trả HTML 'Cannot GET /api/x' khi route không tồn tại (khác 404 JSON có chủ đích)."""
    return r.status_code == 404 and bool(re.search(r"Cannot (GET|POST|PUT|PATCH|DELETE)", r.text or ""))


def new_test_email(tag: str) -> str:
    return f"qa-{secrets.token_hex(3)}-{tag}@{TEST_EMAIL_DOMAIN}"


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "").strip().lower())

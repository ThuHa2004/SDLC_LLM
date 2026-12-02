"""Chạy toàn bộ kiểm thử chức năng trên web con đã build: API -> giao diện -> dọn dữ liệu test.

Trả về (tests, errors, log):
  - tests: mọi ca (pass/fail/warn/skip) để lưu vào Report và hiển thị;
  - errors: ca FAIL + blocking, gom theo file -> Orchestrator đưa vào vòng sửa lỗi của Developer.
"""
import time
from collections import Counter
from typing import Dict, List, Tuple

import requests

from .. import config
from ..schemas import ErrorItem, TestCase
from .api_suite import run_api_suite
from .common import Recorder, preview_base
from .ui_suite import run_ui_suite


def _cleanup(run_id: int) -> str:
    """Nhờ data-service xóa tài khoản/đơn/sản phẩm do bộ test tạo (data-service có quyền docker exec vào DB)."""
    try:
        r = requests.post(f"{config.DATA_SERVICE_URL}/internal/runs/{run_id}/qa-cleanup",
                          headers={"x-internal-token": config.INTERNAL_TOKEN}, timeout=60)
        data = (r.json() or {}).get("data") or {}
        return f"cleanup: {'OK' if data.get('ok') else 'FAILED'} {str(data.get('log') or r.text)[:300]}"
    except Exception as e:  # noqa: BLE001  (dọn dẹp lỗi không làm hỏng kết quả test)
        return f"cleanup exception: {e}"


def summarize(tests: List[TestCase]) -> dict:
    c = Counter(t.status for t in tests)
    return {"total": len(tests), "pass": c["pass"], "fail": c["fail"], "warn": c["warn"], "skip": c["skip"],
            "blocking_fail": sum(1 for t in tests if t.status == "fail" and t.blocking)}


def run_functional(state, port: int) -> Tuple[List[TestCase], List[ErrorItem], str]:
    rec = Recorder()
    t0 = time.time()
    base = preview_base(port)
    ctx = run_api_suite(base, state.spec, state.plan, rec)
    t1 = time.time()
    if not any(t.file == "(hạ tầng)" and t.status == "fail" for t in rec.cases):
        run_ui_suite(state.project_dir, ctx, rec)
    t2 = time.time()
    clean = _cleanup(state.run_id)

    by_file: Dict[str, List[str]] = {}
    for t in rec.cases:
        if t.status == "fail" and t.blocking:
            by_file.setdefault(t.file or "(chung)", []).append(f"[Kiểm thử chức năng] {t.name}: {t.detail}")
    errors = [ErrorItem(file=f, message="\n".join(msgs)[:1500]) for f, msgs in by_file.items()]
    s = summarize(rec.cases)
    log = (f"=== KIỂM THỬ CHỨC NĂNG ({base}) ===\n" + "\n".join(rec.log)
           + f"\n--- {s['pass']}/{s['total']} đạt, {s['fail']} lỗi, {s['warn']} cảnh báo, {s['skip']} bỏ qua"
           + f" | API {t1 - t0:.1f}s, giao diện {t2 - t1:.1f}s\n{clean}")
    return rec.cases, errors, log

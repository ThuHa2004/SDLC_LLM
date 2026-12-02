
"""
Agent 4 — Tester.

1. Kiểm tra tĩnh bằng Validator.
2. Gọi data-service build và chạy website con.
3. Phân loại lỗi hạ tầng và lỗi code.
4. Build OK -> chạy KIỂM THỬ CHỨC NĂNG (app/qa): API lõi, dữ liệu mẫu, phân quyền, API mới theo
   hợp đồng, và giao diện bằng trình duyệt thật (mở từng trang, bấm Thêm vào giỏ, Đặt hàng, Đăng nhập).
5. Trả Report (kèm danh sách ca kiểm thử) để Orchestrator quyết định sửa hoặc dừng.

Lưu ý: data-service chịu trách nhiệm build và chạy web con; Tester kiểm thử trên web đang chạy.
"""

import requests

from .. import config, validator
from ..qa.runner import run_functional, summarize
from ..schemas import ErrorItem, Report
from .base import BaseAgent, State


INFRA_PATTERNS = (
    "failed to fetch anonymous token",
    "failed to authorize",
    "auth.docker.io",
    "registry-1.docker.io",
    "failed to resolve source metadata",
    "temporary failure in name resolution",
    "no such host",
    "network is unreachable",
    "connection timed out",
    "connection refused",
    "cannot connect to the docker daemon",
    "port is already allocated",
    "toomanyrequests",
    "docker hub rate limit",
)


def is_infrastructure_error(message: str) -> bool:
    text = str(message).lower()
    return any(pattern in text for pattern in INFRA_PATTERNS)


class Tester(BaseAgent):
    name = "tester"

    def run(self, state: State, changed=None, **kwargs) -> Report:
        changed = changed or list(state.files.keys())

        # 1. Kiểm tra tĩnh
        static = validator.check_project(
            state.project_dir,
            changed,
            state.plan,
        )

        if static:
            return Report(
                ok=False,
                errors=[ErrorItem(**e) for e in static],
                log="Static validation failed",
            )

        # 2. Yêu cầu data-service build website
        try:
            response = requests.post(
                f"{config.DATA_SERVICE_URL}/internal/runs/"
                f"{state.run_id}/build",
                headers={
                    "x-internal-token": config.INTERNAL_TOKEN
                },
                timeout=900,
            )

            response.raise_for_status()
            payload = response.json()

            if not isinstance(payload, dict):
                raise ValueError("API trả về dữ liệu không hợp lệ")

            data = payload.get("data")

            if not isinstance(data, dict):
                raise ValueError("API thiếu trường data")

        except (requests.RequestException, ValueError) as exc:
            return Report(
                ok=False,
                errors=[
                    ErrorItem(
                        file="(hạ tầng)",
                        message=f"Lỗi gọi API build: {exc}",
                    )
                ],
                log=str(exc),
            )

        # 3. Đọc log và lỗi
        log = str(data.get("log") or "")
        raw_errors = data.get("errors") or []

        errors = []

        for item in raw_errors:
            if not isinstance(item, dict):
                continue

            filename = str(item.get("file") or "(chung)")
            message = str(item.get("message") or "Unknown error")

            if is_infrastructure_error(message):
                filename = "(hạ tầng)"

            errors.append(
                ErrorItem(
                    file=filename,
                    message=message,
                )
            )

        # 4. Trường hợp data-service không trả lỗi
        # nhưng log vẫn chứa thông tin lỗi hạ tầng
        if not data.get("ok") and is_infrastructure_error(log):
            errors = [
                ErrorItem(
                    file="(hạ tầng)",
                    message="Docker build thất bại do hạ tầng. "
                            + log[-1500:],
                )
            ]

        if not data.get("ok") and not errors:
            errors.append(
                ErrorItem(
                    file="(chung)",
                    message="Build thất bại nhưng data-service "
                            "không trả danh sách lỗi. "
                            + log[-1000:],
                )
            )

        # 5. Kiểm thử CHỨC NĂNG trên web đang chạy (mọi lần build OK, cả tạo mới lẫn sửa)
        tests = []
        if bool(data.get("ok")) and not errors:
            if not data.get("port"):
                errors.append(ErrorItem(file="(hạ tầng)", message="Build OK nhưng thiếu port để kiểm thử chức năng"))
            else:
                tests, functional_errors, functional_log = run_functional(state, int(data["port"]))
                errors.extend(functional_errors)
                log += "\n" + functional_log

        # 6. Kết quả cuối: build OK và không còn ca kiểm thử chặn nào lỗi
        return Report(
            ok=bool(data.get("ok")) and not errors,
            errors=errors,
            log=log,
            port=data.get("port"),
            tests=tests,
            summary=summarize(tests) if tests else {},
        )

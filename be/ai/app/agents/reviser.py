
"""
Agent Reviser — Xử lý hội thoại và chỉnh sửa website đã tạo.

Chức năng:
1. intent(): Phân loại chat hoặc revise.
2. plan(): Lập kế hoạch sửa tối thiểu.
3. report(): Thông báo kết quả sửa website.

Reviser không trực tiếp ghi file hoặc lưu lịch sử.
Orchestrator điều phối và Data Service lưu hội thoại.
"""

import json
import re
from typing import List, Optional

from .. import llm, validator
from ..schemas import ApiEndpoint, Plan, RevisionIntent
from ..tools import list_files
from .base import BaseAgent, State


def _json_response(value: str) -> dict:
    """Chuyển phản hồi của LLM thành JSON object."""

    if isinstance(value, dict):
        return value

    raw = str(value or "").strip()

    if raw.startswith("```"):
        raw = re.sub(
            r"^```(?:json)?\s*",
            "",
            raw,
            flags=re.I
        )
        raw = re.sub(r"\s*```$", "", raw).strip()

    try:
        parsed = json.loads(raw)

    except json.JSONDecodeError:
        start = raw.find("{")
        end = raw.rfind("}")

        if start < 0 or end <= start:
            raise ValueError(
                "LLM không trả JSON object hợp lệ"
            )

        try:
            parsed = json.loads(raw[start:end + 1])
        except json.JSONDecodeError as e:
            raise ValueError(
                f"JSON của LLM không hợp lệ: {e}"
            ) from e

    if not isinstance(parsed, dict):
        raise ValueError(
            "LLM phải trả về JSON object"
        )

    return parsed


def _ask(
    system: str,
    payload: dict,
    limit: int = 2500, 
    temperature: float = 0.1
) -> dict:
    """Gọi LLM và phân tích kết quả JSON."""

    out = llm.chat(
        [
            {
                "role": "system",
                "content": system
            },
            {
                "role": "user",
                "content": json.dumps(
                    payload,
                    ensure_ascii=False
                )
            }
        ],
        temperature=temperature,
        max_tokens=limit
    )

    return _json_response(out)

# Đổi đường dẫn file thành tên chức năng mà chủ shop hiểu được
_FRIENDLY = {
    "web/src/components/ProductCard.jsx": "thẻ sản phẩm",
    "web/src/pages/ProductList.jsx": "trang danh sách sản phẩm",
    "web/src/pages/ProductDetail.jsx": "trang chi tiết sản phẩm",
    "web/src/pages/Cart.jsx": "trang giỏ hàng",
    "web/src/pages/Checkout.jsx": "trang thanh toán",
    "web/src/pages/Home.jsx": "trang chủ",
    "web/src/pages/Login.jsx": "trang đăng nhập",
    "web/src/pages/Orders.jsx": "trang đơn hàng",
    "web/src/components/Header.jsx": "phần đầu trang",
    "web/src/components/Footer.jsx": "phần chân trang",
    "web/src/context/CartContext.jsx": "cách website lưu giỏ hàng",
    "web/src/context/AuthContext.jsx": "phần đăng nhập",
    "web/src/api/client.js": "phần kết nối giữa giao diện và máy chủ",
    "web/src/App.jsx": "việc chuyển trang",
}


def _area(path: str) -> str:
    if path in _FRIENDLY:
        return _FRIENDLY[path]
    if path.startswith("web/src/pages/admin/"):
        return "trang quản trị"
    if path.startswith("api/routes/cart"):
        return "phần xử lý giỏ hàng phía máy chủ"
    if path.startswith(("api/routes/auth", "api/middlewares/auth")):
        return "phần xử lý đăng nhập phía máy chủ"
    if path.startswith("api/"):
        return "phần xử lý phía máy chủ"
    if path.startswith("db/"):
        return "dữ liệu mẫu của cửa hàng"
    if path.startswith("web/src/theme"):
        return "giao diện (màu sắc, phông chữ)"
    if path.startswith("web/"):
        return "giao diện website"
    return "một số phần của website"

    # Tên thân thiện cho file chưa có trong bảng _Friendly
    if path.startswith("web/src/pages/"):
        return "một trang của website"
    if path.startswith("web/src/components/"):
        return "một thành phần giao diện"
    if path.startswith("web/"):
        return "giao diện website"


def _areas(paths) -> List[str]:
    seen: List[str] = []
    for p in paths:
        name = _area(p)
        if name not in seen:
            seen.append(name)
    return seen


_TONE = """
Bạn là trợ lý xây dựng website bán hàng, đang nhắn tin với CHỦ CỬA HÀNG (không biết lập trình).
Viết như một đồng nghiệp đáng tin cậy: tự nhiên, ấm áp, ngắn gọn; xưng "mình", gọi "bạn".
QUY TẮC CHUNG:
- Không nhắc tên file, đường dẫn, mã Run, tên hàm/biến/API, hay thuật ngữ như JWT, token, endpoint, component,
  Docker, build. Hãy nói đời thường (ví dụ "thông tin đăng nhập", "máy chủ", "bản xem trước").
- Không chép nguyên văn câu của người dùng và không dán nguyên văn thông báo lỗi.
- Không bịa nguyên nhân: chỉ nêu nguyên nhân khi dữ liệu đầu vào có nói; nếu chưa chắc, nói rõ là dự đoán.
- Không hứa chắc chắn thành công.
"""

_EXPLAIN_SYSTEM = _TONE + """
BỐI CẢNH: bạn vừa đọc mã nguồn và lập xong kế hoạch sửa. Hãy báo lại trong 2-4 câu:
1. Phân loại theo "user_request":
   - Nếu là SỬA LỖI: nêu điều bạn tìm thấy (nguyên nhân) dựa trên "diagnosis" và "details"; chưa rõ thì nói
     mình sẽ kiểm tra kỹ trong lúc sửa.
   - Nếu là THÊM/ĐỔI TÍNH NĂNG hoặc GIAO DIỆN: nói ngắn gọn bạn sẽ làm gì và nó sẽ hiển thị ở đâu.
2. Sẽ chỉnh ở những phần nào: dùng ĐÚNG các tên trong "areas_to_change".
3. Hẹn sẽ báo khi xong.
CHỈ TRẢ JSON: {"message": "..."}
"""

_REPORT_SYSTEM = _TONE + """
BỐI CẢNH: website đã được sửa xong và bản xem trước đã khởi động thành công. Hãy báo lại trong 2-4 câu:
1. Đã sửa gì và ở phần nào (dùng các tên trong "areas_changed", dựa trên "diagnosis" và "details").
2. Một gợi ý thử lại thật cụ thể liên quan đến yêu cầu của người dùng (ví dụ "bạn thử bấm Mua ngay ở một sản phẩm").
3. Dựa vào "auto_tests": nói ngắn mình đã tự kiểm tra bao nhiêu chức năng (vd "mình đã tự chạy thử 30 bước như đặt hàng,
   thêm vào giỏ, trang quản trị và đều ổn"). Có "warnings" thì nói nhẹ phần cần bạn xem thêm. Không có auto_tests thì không nhắc.
4. Mời báo lại nếu vẫn chưa đúng ý. Không hứa chắc chắn 100%.
CHỈ TRẢ JSON: {"message": "..."}
"""

_FAIL_SYSTEM = _TONE + """
BỐI CẢNH: lần chỉnh sửa vừa rồi KHÔNG thành công. Hãy giải thích trung thực trong 3-4 câu:
1. Mình đã thử làm gì (dựa trên "user_request" và "areas_attempted").
2. Vì sao chưa được: dịch "technical_error" ra lời đời thường và phân loại đúng:
   - sự cố hệ thống, mạng, khởi động chậm (lỗi Docker, registry, timeout, hạ tầng, smoke...) -> nói đây là sự cố
     tạm thời của hệ thống, KHÔNG phải do yêu cầu của bạn, thử lại sau ít phút thường được;
   - mình đã sửa nhưng website chạy chưa ổn sau nhiều lần thử -> nói thật như vậy;
   - chưa xác định rõ phần cần sửa hoặc kế hoạch không hợp lệ -> xin bạn mô tả cụ thể hơn.
3. Tình trạng website hiện tại theo "website_status" (bản đang dùng còn hoạt động hay không).
4. Gợi ý một bước tiếp theo cụ thể.
Không đổ lỗi cho người dùng.
CHỈ TRẢ JSON: {"message": "..."}
"""

def _test_digest(state: State) -> dict:
    """Tóm tắt kết quả kiểm thử chức năng cho tin nhắn (chỉ tên ca, không chi tiết kỹ thuật)."""
    rep = getattr(state, "report", None)
    tests = list(getattr(rep, "tests", None) or [])
    if not tests:
        return {}
    return {
        "total_passed": sum(1 for t in tests if t.status == "pass"),
        "examples_passed": [t.name for t in tests if t.status == "pass"][:8],
        "warnings": [t.name for t in tests if t.status in ("warn", "fail")][:5],
    }


class Reviser(BaseAgent):
    name = "reviser"

    # =====================================================
    # 1. PHÂN LOẠI HỘI THOẠI
    # =====================================================

    def intent(
        self,
        state: State,
        base_plan: Optional[dict] = None
    ) -> RevisionIntent:
        """
        Phân loại tin nhắn khi website đã tồn tại.

        action = chat:
            Trả lời bình thường, không sửa website.

        action = revise:
            Người dùng muốn chỉnh sửa website.

        Lịch sử được Data Service lưu vào MySQL.
        """

        messages = [
            {
                "role": m.get("role", "user"),
                "content": str(
                    m.get("content") or ""
                )[:1500]
            }
            for m in state.messages[-8:]
            if isinstance(m, dict)
        ]

        last_user = next(
            (
                m["content"]
                for m in reversed(messages)
                if m["role"] == "user"
            ),
            ""
        )

        system = """
Bạn là AI hỗ trợ người dùng khi website đã được tạo.

NHIỆM VỤ:
Đọc hội thoại và xác định người dùng muốn:
- CHAT: Trò chuyện, hỏi đáp, giải thích.
- REVISE: Chỉnh sửa website đang tồn tại.

=== ACTION = CHAT ===

Sử dụng khi:
- Chào hỏi.
- Trò chuyện bình thường.
- Hỏi chức năng website.
- Hỏi cách sử dụng website.
- Yêu cầu giải thích code hoặc hệ thống.
- Không có yêu cầu thay đổi website.

Khi chat:
- Trả lời tự nhiên bằng tiếng Việt.
- Sử dụng lịch sử hội thoại gần nhất.
- Không yêu cầu xác nhận lại Spec.
- Không tự tạo Run hoặc chỉnh sửa file.

=== ACTION = REVISE ===

Sử dụng khi:
- Người dùng yêu cầu sửa lỗi website.
- Muốn thay đổi hoặc thêm chức năng.
- Muốn thay đổi nội dung website.
- Muốn chỉnh sửa giao diện hoặc bố cục.
- Muốn sửa nút bấm, API hoặc logic hoạt động.

Khi revise:
- Chỉ ghi nhận đúng yêu cầu người dùng.
- Không mở rộng sang các tính năng khác.
- Không tự thay đổi CSS/theme nếu không yêu cầu.
- Không đề nghị tạo lại toàn bộ website.
- change_request phải rõ ràng và cụ thể.

=== CÁCH VIẾT "reply" KHI ACTION = REVISE ===

Người dùng là chủ cửa hàng, không biết lập trình. Đây là tin nhắn ĐẦU TIÊN họ thấy:
- 1-2 câu, tự nhiên, xưng "mình", gọi "bạn". Nếu người dùng đang bực bội (nút bấm không được...),
  nói ngắn gọn là mình hiểu sự bất tiện đó.
- Diễn đạt lại vấn đề bằng lời của mình, KHÔNG chép nguyên văn câu của người dùng.
- Nói mình sẽ kiểm tra/sửa phần nào ở mức chức năng (ví dụ "nút Mua ngay và Thêm vào giỏ ở trang sản phẩm"),
  rồi sẽ báo lại khi xong.
- Chưa biết nguyên nhân thì KHÔNG bịa; chỉ nói sẽ kiểm tra.
- Tuyệt đối không nhắc mã Run, tên file, đường dẫn, tên component/hàm, thuật ngữ lập trình.
- Không hỏi lại nếu yêu cầu đã đủ rõ.
Ví dụ phong cách (không chép lại): "Mình hiểu rồi, hai nút Mua ngay và Thêm vào giỏ đang bấm không có
phản ứng. Mình sẽ kiểm tra cách chúng hoạt động và sửa lại, xong mình báo bạn nhé."

=== QUY TẮC ===

1. Đọc tin nhắn mới nhất cùng lịch sử gần nhất.
2. Không nhầm câu hỏi với yêu cầu sửa code.
3. Không lấy toàn bộ Spec làm yêu cầu sửa.
4. Nếu chỉ sửa một nút, không yêu cầu sửa cả website.
5. summary lưu ngữ cảnh quan trọng.
6. spec_draft chỉ cập nhật khi thật sự cần.
7. Trả lời bằng tiếng Việt.

CHỈ TRẢ JSON OBJECT:

{
    "action": "chat",
    "reply": "Nội dung trả lời người dùng",
    "change_request": "",
    "summary": "",
    "spec_draft": null
}

action chỉ được là "chat" hoặc "revise".
Không trả Markdown.
"""

        data = _ask(
            system,
            {
                "messages": messages,
                "summary": state.summary or "",
                "existing_spec": (
                    state.spec.model_dump()
                    if state.spec else None
                ),
                "base_plan": base_plan or {},
                "latest_user_message": last_user
            },
            limit=2500, 
            temperature=0.4
        )

        # Chuẩn hóa action
        action = str(
            data.get("action") or "chat"
        ).strip().lower()

        data["action"] = (
            "revise"
            if action == "revise"
            else "chat"
        )

        # Xử lý khi LLM không trả reply
        if not data.get("reply"):
            data["reply"] = (
                "Mình đã nhận yêu cầu chỉnh sửa website của bạn và sẽ xem lại phần này ngay."
                if data["action"] == "revise"
                else "Bạn cần mình hỗ trợ điều gì?"
            )

        # Xử lý trường hợp LLM trả null
        data["summary"] = (
            data.get("summary")
            or state.summary
            or ""
        )

        data["change_request"] = (
            data.get("change_request")
            or ""
        )

        # Nếu revise nhưng thiếu mô tả,
        # sử dụng tin nhắn mới nhất của user.
        if data["action"] == "revise":
            if not data["change_request"].strip():
                data["change_request"] = last_user

        return RevisionIntent.model_validate(data)

    # Thêm hàm _pick_evidence_files để chuẩn đoán dùng chung cho mọi yêu cầu. 
    def _pick_evidence_files(self, state: State, paths: List[str]) -> List[str]:
        """Chọn tối đa 8 file cần ĐỌC để hiểu yêu cầu (rẻ: chỉ gửi danh sách tên file)."""
        system = """
Bạn chọn những file cần ĐỌC để hiểu rõ yêu cầu chỉnh sửa website.
Ưu tiên: file giao diện liên quan trực tiếp; file lưu trạng thái/ngữ cảnh (context);
client gọi API; route API tương ứng; App.jsx khi có thể cần thêm trang mới;
file SQL khi liên quan dữ liệu. Chỉ chọn trong danh sách được đưa, tối đa 8 file.
CHỈ TRẢ JSON: {"files": ["path1", "path2"]}
"""
        data = _ask(system, {"change_request": state.change_request or "", "all_files": paths[:400]},
                    limit=400, temperature=0.0)
        files = data.get("files") if isinstance(data.get("files"), list) else []
        return [p for p in files if isinstance(p, str) and p in paths][:8]
    # =====================================================
    # 2. LẬP KẾ HOẠCH SỬA WEBSITE
    # =====================================================

    def plan(
        self,
        state: State,
        base_plan: Optional[dict],
        errors: Optional[List[str]] = None
    ) -> Plan:
        """
        Lập kế hoạch sửa website.

        Chỉ chọn file liên quan trực tiếp đến yêu cầu.
        Không tự sinh lại toàn bộ website.
        """

        if (
            not state.project_dir
            or not state.project_dir.is_dir()
        ):
            raise ValueError(
                "Thiếu thư mục website hiện tại"
            )

        paths = sorted(
            p for p in list_files(state.project_dir)
            if not p.startswith(
                ("node_modules/", ".git/")
            )
            and not p.endswith(".env")
        )

        editable = [
            p for p in paths
            if validator.is_editable(p, state.manifest)
        ]
        # Chẩn đoán từ SOURCE thật trước khi Plan. Không đoán API/token.
        from ..tools import read_file
        request = (state.change_request or "").lower()
        # Danh sách nền cho nhóm giỏ hàng/đăng nhập (giữ hành vi cũ) + file do LLM chọn cho mọi yêu cầu
        base_paths = [
            "web/src/api/client.js", "web/src/context/CartContext.jsx",
            "web/src/context/AuthContext.jsx", "web/src/pages/ProductDetail.jsx",
            "web/src/components/ProductCard.jsx", "web/src/pages/ProductList.jsx",
            "api/routes/cart.js", "api/routes/auth.js", "api/middlewares/auth.js",
            "api/app.js", "web/src/App.jsx",
        ] if any(x in request for x in ("giỏ", "cart", "mua ngay", "đăng nhập", "token")) else []
        try:
            picked = self._pick_evidence_files(state, paths)
        except Exception:  # noqa: BLE001  (không để bước phụ làm hỏng việc lập kế hoạch)
            picked = []
        evidence, budget = {}, 40000          # giới hạn tổng ký tự gửi cho LLM
        for rel in dict.fromkeys(base_paths + picked):
            if rel in paths and budget > 0:
                content = read_file(state.project_dir, rel)
                if content:
                    evidence[rel] = content[:6000]
                    budget -= len(evidence[rel])

        system = """
Bạn là lập trình viên chuyên sửa lỗi website đã tồn tại.

NHIỆM VỤ:
Lập PLAN SỬA TỐI THIỂU theo yêu cầu hiện tại.

QUY TẮC:

1. Chỉ sửa những file thật sự cần thiết.
2. Ưu tiên sửa một file nếu có thể.
3. Yêu cầu nhỏ thường chỉ cần 1-3 file.
4. Chỉ thêm, sửa hoặc xóa trang và chức năng khi cần thiết để đáp ứng yêu cầu người dùng.
5. Chỉ thay đổi CSS, theme, font, màu sắc khi liên quan trực tiếp đến yêu cầu người dùng.
6. Không sửa Home, Header, Footer nếu không liên quan.
7. Không sửa App.jsx nếu không thay đổi route/import.
8. Cho phép bổ sung bảng SQL hoặc API khi thực sự cần thiết để đáp ứng nghiệp vụ và được manifest cho phép. Không tạo thành phần dư thừa hoặc trùng lặp.
9. Giữ nguyên logic, giao diện và chức năng đang đúng.
10. base_plan chỉ dùng làm ngữ cảnh, không phải danh sách việc phải làm lại.
11. Chỉ chọn path hợp lệ theo manifest.
12. files_to_edit phải là file đã tồn tại.
13. files_to_add chỉ dùng khi thật sự cần file mới.
14. Goal phải nêu chính xác cần sửa phần nào.
15. Nếu thiếu thông tin xác định file lỗi, không đoán bừa.
16. Đọc source_evidence và chọn file nguyên nhân thật: auth, context, API client, API route đều có quyền sửa.
17. Không được bỏ qua API/middleware chỉ vì lỗi biểu hiện ở nút bấm.
18. "summary" viết 1-2 câu cho người không rành kỹ thuật: NGUYÊN NHÂN lỗi (chỉ nêu khi đã thấy bằng chứng
    trong source_evidence; nếu chưa chắc, ghi rõ là suy đoán) và hướng sửa.
19. Mỗi "goal" nêu rõ vì sao file đó cần sửa và sửa gì.
20. api_contract CHỈ chứa API mở rộng, không chứa API lõi đã tồn tại trong template.
21. Các API lõi gồm: auth, categories, products, cart, orders, payments, health.
22. Khi yêu cầu liên quan đến API lõi, ưu tiên tái sử dụng hoặc chỉnh sửa file route hiện có nếu manifest cho phép.
23. Không khai báo lại API lõi trong api_contract, kể cả khi cần chỉnh sửa logic nghiệp vụ của API đó.
24. Nếu cần API mở rộng mới, sử dụng namespace riêng, không trùng API lõi và đặt file trong api/routes/custom/.
25. Nếu không cần tạo API mở rộng mới thì trả api_contract rỗng hoặc giữ các API mở rộng hợp lệ còn được sử dụng.
26. Khi validation_errors báo API trùng API lõi, phải
    loại bỏ khai báo sai khỏi api_contract và lập lại kế hoạch sử dụng hoặc chỉnh sửa API hiện có.
27. Phải kiểm tra sự nhất quán giữa Frontend, Backend, API contract và Database khi sửa chức năng.
28. Cho phép thêm, sửa, xóa chức năng hoặc thay đổi giao diện theo yêu cầu người dùng trong phạm vi manifest.
    Không tự ý thay đổi các chức năng không liên quan.
29. Không tạo API mới chỉ để né lỗi Validator. API mới phải có lý do nghiệp vụ rõ ràng.
30. Khi chỉnh sửa chức năng hiện có, phải bảo toàn các hành vi đang hoạt động đúng và xác định những trường
    hợp cần kiểm thử hồi quy.

ĐẦU RA:
Chỉ trả JSON object theo schema:

{
    "summary": "Mục tiêu sửa",
    "files_to_edit": [
        {
            "path": "web/src/components/ProductCard.jsx",
            "goal": "Sửa handler nút thêm giỏ hàng"
        }
    ],
    "files_to_add": [],
    "api_contract": [],
    "db_changes": [],
    "theme": {}
}

Không trả Markdown.
"""

        data = _ask(
            system,
            {
                "change_request": (
                    state.change_request or ""
                ),
                "spec": (
                    state.spec.model_dump()
                    if state.spec else {}
                ),
                "base_plan": base_plan or {},
                "editable_files": editable[:300],
                "manifest_editable_patterns": (
                    state.manifest.get(
                        "editable",
                        []
                    )
                ),
                "validation_errors": errors or [],
                "source_evidence": evidence
            },
            limit=3500
        )

        # Chuẩn hóa dữ liệu Plan
        for key in (
            "files_to_edit",
            "files_to_add",
            "api_contract",
            "db_changes"
        ):
            if data.get(key) is None:
                data[key] = []

        if not isinstance(data.get("theme"), dict):
            data["theme"] = {}

        if not isinstance(data.get("summary"), str):
            data["summary"] = str(
                data.get("summary") or ""
            )

        plan = Plan.model_validate(data)

        # Ghi log API do Reviser sinh ra để chẩn đoán.
        print(
            "[reviser] Generated API contracts:",
            [
                (ep.method.upper(), ep.path)
                for ep in plan.api_contract
            ],
            flush=True
        )

        # Giữ hợp đồng API mở rộng hợp lệ của website cũ
        # để Validator không báo nhầm API bị thiếu.
        previous = (
            (base_plan or {}).get("api_contract", [])
            if isinstance(base_plan, dict)
            else []
        )

        known = {
            (ep.method.upper(), ep.path)
            for ep in plan.api_contract
        }

        for entry in previous:
            ep = ApiEndpoint.model_validate(entry)

            seg = validator.contract_segment(ep.path)

            # Không kế thừa API lõi vào API Contract.
            if seg in validator.CORE_API_SEGMENTS:
                print(
                    f"[reviser] Ignored inherited core API: "
                    f"{ep.method} {ep.path}",
                    flush=True
                )
                continue

            key = (
                ep.method.upper(),
                ep.path
            )

            if key not in known:
                plan.api_contract.append(ep)
                known.add(key)
            
            print(
                "[reviser] Final API contracts:",
                # "api/routes/cart.js",
                # "api/routes/orders.js",
                # "api/routes/payments.js",
                # "api/routes/auth.js",
                # "api/middlewares/auth.js",
                # "web/src/pages/Cart.jsx",
                # "web/src/pages/Checkout.jsx",
                [
                    (ep.method.upper(), ep.path)
                    for ep in plan.api_contract
                ],
                flush=True
            )

        return plan
    # =====================================================
    # 3. NÓI CHUYỆN VỚI NGƯỜI DÙNG (ngôn ngữ đời thường)
    # =====================================================

    def explain_plan(self, state: State) -> str:
        """Tin giữa chừng: nguyên nhân tìm được + sẽ sửa những phần nào."""
        plan = getattr(state, "plan", None)
        if not plan:
            return ""
        areas = _areas(plan.all_paths())
        if not areas:
            return ""
        fallback = ("Mình đã xem lại website và sẽ chỉnh ở: " + ", ".join(areas)
                    + ". Sửa xong mình báo bạn ngay nhé.")
        try:
            data = _ask(_EXPLAIN_SYSTEM, {
                "user_request": state.change_request or "",
                "diagnosis": plan.summary or "",
                "details": [t.goal for t in (plan.files_to_edit + plan.files_to_add)],
                "areas_to_change": areas,
            }, limit=600, temperature=0.4)
            return str(data.get("message") or "").strip() or fallback
        except Exception:  # noqa: BLE001  (tin nhắn phụ, không được làm hỏng tiến trình)
            return fallback

    def report(self, state: State, changed: List[str]) -> str:
        """Tin cuối khi sửa thành công."""
        if not changed:
            return "Mình đã kiểm tra lại website, hiện chưa cần thay đổi gì thêm."
        plan = getattr(state, "plan", None)
        areas = _areas(changed)
        fallback = ("Mình đã cập nhật xong ở: " + ", ".join(areas)
                    + ". Bạn thử lại ở khung Preview giúp mình, nếu chưa đúng ý cứ báo nhé.")
        try:
            data = _ask(_REPORT_SYSTEM, {
                "user_request": state.change_request or "",
                "diagnosis": (plan.summary if plan else "") or "",
                "details": [t.goal for t in (plan.files_to_edit + plan.files_to_add)] if plan else [],
                "areas_changed": areas,
                "auto_tests": _test_digest(state),
            }, limit=700, temperature=0.4)
            return str(data.get("message") or "").strip() or fallback
        except Exception:  # noqa: BLE001
            return fallback

    def explain_failure(self, state: Optional[State], error_text: str, site_status: str = "") -> str:
        """Tin khi sửa thất bại: vì sao chưa được + tình trạng web hiện tại + bước tiếp theo."""
        request = (getattr(state, "change_request", "") or "") if state else ""
        plan = getattr(state, "plan", None) if state else None
        try:
            data = _ask(_FAIL_SYSTEM, {
                "user_request": request,
                "technical_error": str(error_text)[:800],
                "areas_attempted": _areas(plan.all_paths()) if plan else [],
                "website_status": site_status,
            }, limit=700, temperature=0.4)
            return str(data.get("message") or "").strip()
        except Exception:  # noqa: BLE001
            return ""   # orchestrator sẽ dùng câu dự phòng

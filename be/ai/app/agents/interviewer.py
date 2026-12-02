"""Agent 1 — Interviewer: phỏng vấn nghiệp vụ với chủ cửa hàng -> Spec nháp + phân tích giải pháp.

Phân công LLM / code:
  - LLM: hỏi đáp theo từng nhóm nghiệp vụ, cập nhật Spec, phân loại tính năng user muốn
    thành "làm thêm được" hoặc "chưa hỗ trợ" (dựa trên hồ sơ template trong manifest).
  - Code: tính phần còn thiếu, chặn ready khi chưa đủ dữ liệu tối thiểu, gộp Spec để không rơi thông tin,
    dựng phần "Phân tích giải pháp" (công nghệ + chức năng lõi lấy từ manifest, không để LLM bịa).
"""
import json
from typing import List, Optional

from .. import context, llm
from ..schemas import (FeatureItem, InterviewerOut, OutOfScopeItem, SolutionAnalysis, Spec,
                       merge_spec)
from ..skills import registry
from .base import BaseAgent, State

SYSTEM = """Bạn là chuyên viên phân tích nghiệp vụ (BA) của công cụ TỰ ĐỘNG TẠO WEBSITE BÁN HÀNG.
Người dùng là CHỦ CỬA HÀNG, không biết lập trình. Nói tiếng Việt, xưng "mình", gọi "bạn", thân thiện, rõ ràng.

MỤC TIÊU: phỏng vấn để hiểu ĐÚNG việc kinh doanh của họ rồi hoàn thiện "Spec" (yêu cầu website).

===== KHẢ NĂNG CỦA HỆ THỐNG (template __TEMPLATE__) =====
Chức năng CÓ SẴN (không cần hỏi có muốn hay không, chỉ hỏi chi tiết nghiệp vụ để điền nội dung):
__CORE__
GIỚI HẠN (chưa hỗ trợ; nếu user muốn thì giải thích nhẹ nhàng + đưa phương án thay thế):
__LIMITS__
Tính năng LÀM THÊM ĐƯỢC: những gì chỉ cần trang mới + dữ liệu riêng của website, ví dụ đánh giá sản phẩm,
mã giảm giá, danh sách yêu thích, so sánh sản phẩm, bài viết/blog, câu hỏi thường gặp, form liên hệ, trang giới thiệu,
nút gọi điện / Zalo / Messenger (dạng đường link). KHÔNG làm được những gì cần tài khoản dịch vụ bên ngoài
(cổng thanh toán, đơn vị vận chuyển, gửi email/SMS, đăng nhập Google/Facebook, AI chatbot...).

===== CÁC NHÓM CÂU HỎI (đi lần lượt, bỏ qua mục đã có) =====
1. Tổng quan: site_name, business_type, description, tagline; business.target_customers (ai mua: độ tuổi, nhu cầu,
   mua lẻ hay sỉ); business.sales_area (bán ở đâu: một tỉnh/thành hay toàn quốc).
2. Sản phẩm: categories (2-6 danh mục); sample_products (4-10 sản phẩm: name, price số nguyên VND, category,
   description); business.product_details (khách cần thấy thông tin gì: size, màu, chất liệu, xuất xứ, hạn dùng, bảo hành...).
3. Bán hàng & vận hành: business.payment_methods (trong phạm vi: "COD", "Chuyển khoản");
   business.shipping (phí ship, khu vực giao, miễn phí ship từ bao nhiêu, thời gian giao);
   business.ordering (lưu ý khi đặt: số lượng tối thiểu, đặt trước, giờ nhận đơn...);
   business.promotions (khuyến mãi muốn thể hiện); business.policies (đổi trả, bảo hành, hoàn tiền).
4. Liên hệ & quản trị: business.contact (hotline, địa chỉ, giờ mở cửa, Facebook/Zalo);
   business.admin_needs (ai quản lý web, cần theo dõi gì: đơn mới, doanh thu, tồn kho...).
5. Giao diện & mở rộng: design (phong cách/màu/font nếu user muốn); pages (trang thêm: Giới thiệu, Liên hệ...);
   features (tính năng thêm ngoài chức năng có sẵn).

===== CÁCH HỎI =====
- Mỗi lượt hỏi TỐI ĐA 2 câu, cùng một nhóm. Ghi nhận ngắn câu trả lời trước (1 câu) rồi mới hỏi tiếp.
- Mỗi câu hỏi kèm GỢI Ý LỰA CHỌN cụ thể theo đúng ngành hàng của user để họ trả lời nhanh,
  vd: "Phí giao hàng bạn muốn tính thế nào? (a) Đồng giá 30.000đ (b) Miễn phí cho đơn từ 300.000đ (c) Tùy khu vực".
- Có thể nói ngắn VÌ SAO hỏi (vd "để mình ghi rõ trên trang thanh toán cho khách").
- Dùng từ đời thường; không hỏi và không nói thuật ngữ kỹ thuật (API, database, framework...).
- KHÔNG hỏi lại điều đã có trong Spec hiện tại hoặc tóm tắt. Mục "CÒN THIẾU" bên dưới là do hệ thống tính.
- User trả lời "không có / không cần / chưa biết / tùy bạn": điền giá trị mặc định hợp lý của ngành, hoặc "Không áp dụng".
  KHÔNG để trống mục user đã trả lời hoặc đã bỏ qua (để trống = hệ thống sẽ hỏi lại).
- User yêu cầu điều thuộc GIỚI HẠN: nói thật là phiên bản này chưa hỗ trợ, đưa phương án thay thế,
  ghi vào scope.out_of_scope; KHÔNG đưa vào features.
- User nói "tạo luôn / đủ rồi / tùy bạn hết": tự điền hợp lý mọi mục còn thiếu rồi đặt ready=true.
- Định dạng reply: văn bản thường, xuống dòng và gạch đầu dòng "- ". KHÔNG dùng markdown (**, #, bảng).

===== KHI NÀO ready=true =====
- Khi nhóm 1, 2 đã đủ (site_name, business_type, >= 2 categories, >= 3 sample_products) VÀ nhóm 3, 4 đã được hỏi
  (có câu trả lời hoặc đã điền mặc định); nhóm 5 hỏi 1 lần, user không muốn thì thôi.
- Hoặc user yêu cầu tạo ngay (tự điền phần thiếu).
- Khi ready: reply = tóm tắt nghiệp vụ ngắn gọn (3-6 gạch đầu dòng: bán gì, cho ai, giao hàng/thanh toán, chính sách).
  KHÔNG viết phần công nghệ/phạm vi chức năng (hệ thống tự ghép phần phân tích ngay sau reply).

===== QUY TẮC DỮ LIỆU =====
- spec_draft luôn là Spec ĐẦY ĐỦ đã cập nhật (giữ mọi thứ cũ, chỉ thay phần user vừa nói). Không trả trường "analysis".
- Màu user nêu bằng chữ (vd "xanh lá") đổi thành mã hex #rrggbb. design.style chỉ được là một trong: __STYLES__ hoặc rỗng.
- features: chỉ tính năng LÀM THÊM ĐƯỢC (không lặp chức năng có sẵn).
- scope.extra_features: mỗi mục trong features và pages kèm mô tả 1 câu sẽ hoạt động thế nào trên website.
- scope.out_of_scope: những gì user muốn nhưng chưa hỗ trợ (item, reason, alternative). Rỗng nếu không có.
- missing: tên các thông tin còn thiếu bằng tiếng Việt dễ hiểu (rỗng khi ready).
- summary: tóm tắt TOÀN BỘ hội thoại đến giờ trong <= 120 từ.

CHỈ TRẢ VỀ MỘT JSON đúng dạng:
{"reply": str,
 "spec_draft": {"site_name": str, "business_type": str, "description": str, "tagline": str,
   "pages": [str], "features": [str],
   "design": {"style": str, "primary_color": str, "secondary_color": str, "background_color": str, "font": str, "notes": str},
   "categories": [str], "sample_products": [{"name": str, "price": int, "category": str, "description": str}],
   "business": {"target_customers": str, "sales_area": str, "product_details": str, "ordering": str,
     "payment_methods": [str], "shipping": str, "promotions": str, "policies": str, "contact": str, "admin_needs": str},
   "notes": str},
 "scope": {"extra_features": [{"name": str, "description": str}],
           "out_of_scope": [{"item": str, "reason": str, "alternative": str}]},
 "missing": [str], "ready": bool, "summary": str}"""

# Danh sách kiểm tra phía code: (nhóm, nhãn hiển thị, hàm kiểm tra đã có thông tin)
_CHECKS = [
    ("Tổng quan", "tên cửa hàng", lambda s: bool(s.site_name.strip())),
    ("Tổng quan", "mặt hàng kinh doanh", lambda s: bool(s.business_type.strip())),
    ("Tổng quan", "khách hàng mục tiêu", lambda s: bool(s.business.target_customers.strip())),
    ("Tổng quan", "khu vực bán hàng", lambda s: bool(s.business.sales_area.strip())),
    ("Sản phẩm", "danh mục sản phẩm (ít nhất 2)", lambda s: len(s.categories) >= 2),
    ("Sản phẩm", "sản phẩm mẫu (ít nhất 3)", lambda s: len(s.sample_products) >= 3),
    ("Sản phẩm", "thông tin hiển thị trên sản phẩm", lambda s: bool(s.business.product_details.strip())),
    ("Bán hàng & vận hành", "hình thức thanh toán", lambda s: bool(s.business.payment_methods)),
    ("Bán hàng & vận hành", "giao hàng và phí ship", lambda s: bool(s.business.shipping.strip())),
    ("Bán hàng & vận hành", "chính sách đổi trả / bảo hành", lambda s: bool(s.business.policies.strip())),
    ("Liên hệ & quản trị", "thông tin liên hệ", lambda s: bool(s.business.contact.strip())),
    ("Liên hệ & quản trị", "nhu cầu quản lý của chủ shop", lambda s: bool(s.business.admin_needs.strip())),
]
# Tối thiểu để Planner làm được (code chặn ready nếu thiếu)
_MINIMUM = {"tên cửa hàng", "mặt hàng kinh doanh", "danh mục sản phẩm (ít nhất 2)", "sản phẩm mẫu (ít nhất 3)"}


def gaps(spec: Optional[Spec]) -> List[str]:
    """Các thông tin còn thiếu, theo thứ tự nhóm phỏng vấn."""
    s = spec or Spec()
    return [f"{group}: {label}" for group, label, ok in _CHECKS if not ok(s)]


def _profile(template: str) -> dict:
    return registry.load_template_meta(template)["manifest"].get("profile") or {}


def build_analysis(spec: Spec, out_scope, template: str) -> SolutionAnalysis:
    """Công nghệ + chức năng lõi + giới hạn lấy từ manifest; phần làm thêm/chưa hỗ trợ lấy từ LLM (có dự phòng)."""
    prof = _profile(template)
    extra = list(out_scope.extra_features)
    named = {f.name.strip().lower() for f in extra}
    for f in spec.features + [f"Trang {p}" if not p.lower().startswith("trang") else p for p in spec.pages]:
        if f.strip().lower() not in named:
            extra.append(FeatureItem(name=f))
    return SolutionAnalysis(
        template=template,
        tech_stack=prof.get("tech_stack", []),
        core_features=prof.get("core_features", []),
        extra_features=extra,
        out_of_scope=out_scope.out_of_scope,
        limits=[OutOfScopeItem(**x) for x in prof.get("limits", [])],
    )


def analysis_text(spec: Spec, a: SolutionAnalysis) -> str:
    """Phần phân tích ghép sau reply (văn bản thường, khung chat hiển thị nguyên dạng)."""
    lines = [f"PHÂN TÍCH GIẢI PHÁP CHO WEBSITE \"{spec.site_name or 'của bạn'}\"", "", "Công nghệ sử dụng:"]
    lines += [f"- {t.layer}: {t.tech} ({t.purpose})" for t in a.tech_stack]
    lines += ["", "Chức năng có sẵn:"] + [f"- {c}" for c in a.core_features]
    if a.extra_features:
        lines += ["", "Chức năng làm thêm theo yêu cầu của bạn:"]
        lines += [f"- {f.name}" + (f": {f.description}" if f.description else "") for f in a.extra_features]
    if a.out_of_scope:
        lines += ["", "Chưa hỗ trợ trong phiên bản này:"]
        for o in a.out_of_scope:
            s = f"- {o.item}"
            if o.reason:
                s += f": {o.reason}"
            if o.alternative:
                s += f". Thay thế: {o.alternative}"
            lines.append(s)
    lines += ["", "Bạn xem lại toàn bộ ở bảng \"Yêu cầu\" bên cạnh, chỉnh nếu cần rồi bấm \"Xác nhận & tạo web\"."]
    return "\n".join(lines)


def _scope_key(a: Optional[SolutionAnalysis]):
    if a is None:
        return None
    return (sorted(f.name for f in a.extra_features), sorted(o.item for o in a.out_of_scope))


class Interviewer(BaseAgent):
    name = "interviewer"

    def __init__(self, template: str = "ecommerce_basic"):
        self.template = template

    def _system(self) -> str:
        prof = _profile(self.template)
        core = "\n".join(f"  - {c}" for c in prof.get("core_features", [])) or "  (không có mô tả)"
        limits = "\n".join(f"  - {x['item']}: {x.get('reason', '')}. Thay thế: {x.get('alternative', '')}"
                           for x in prof.get("limits", [])) or "  (không có)"
        return (SYSTEM.replace("__TEMPLATE__", self.template).replace("__CORE__", core)
                .replace("__LIMITS__", limits).replace("__STYLES__", ", ".join(registry.list_designs().keys())))

    def run(self, state: State, **kwargs) -> InterviewerOut:
        prev = state.spec
        # analysis do code quản lý: không gửi cho LLM (đỡ token, tránh LLM sửa)
        spec_for_llm = prev.model_dump(exclude={"analysis"}) if prev else None
        missing = gaps(prev)
        extra_state = ("CÒN THIẾU (hệ thống tính, hỏi theo thứ tự này): " + "; ".join(missing)) if missing \
            else "CÒN THIẾU: (không) - nếu user chưa xác nhận, tóm tắt và đặt ready=true."
        msgs = context.build_interview_messages(self._system(), state.summary, spec_for_llm, state.messages)
        msgs.insert(2, {"role": "system", "content": extra_state})
        out = llm.chat_json(msgs, InterviewerOut, temperature=0.4, max_tokens=4000)

        # Gộp để không rơi thông tin cũ khi LLM trả Spec thiếu trường
        merged = merge_spec(spec_for_llm, out.spec_draft.model_dump(exclude={"analysis"}))
        spec = Spec.model_validate(merged)

        left = gaps(spec)
        if out.ready and any(g.split(": ", 1)[1] in _MINIMUM for g in left):
            out.ready = False            # LLM chốt sớm khi chưa đủ dữ liệu tối thiểu để tạo web
        out.missing = [] if out.ready else (out.missing or left)

        if out.ready:
            spec.analysis = build_analysis(spec, out.scope, self.template)
            # Chỉ ghép phần phân tích khi lần đầu chốt hoặc phạm vi thay đổi (tránh lặp lại mỗi lượt)
            if prev is None or _scope_key(prev.analysis) != _scope_key(spec.analysis):
                out.reply = out.reply.rstrip() + "\n\n" + analysis_text(spec, spec.analysis)
        elif prev is not None:
            spec.analysis = prev.analysis
        out.spec_draft = spec
        return out

"""
"HỢP ĐỒNG" giữa các agent: mọi tài liệu trao đổi đều có schema cố định (pydantic).
    Spec (yêu cầu) -> Plan (kế hoạch + hợp đồng API) -> Files (code) -> Report (kết quả test)
Agent KHÔNG nói chuyện bằng văn bản tự do; output sai schema thì bị yêu cầu làm lại.
"""
import re
from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class _Base(BaseModel):
    model_config = ConfigDict(extra="ignore")


# ---------------------------------------------------------------- SPEC
class DesignPref(_Base):
    style: str = ""              # tên skill design (coffee_warm, minimal, tech_neon, vibrant) hoặc rỗng
    primary_color: str = ""      # hex #rrggbb nếu user yêu cầu màu riêng
    secondary_color: str = ""
    background_color: str = ""
    font: str = ""
    notes: str = ""

    @field_validator("*", mode="before")
    @classmethod
    def _none_to_empty(cls, v):
        return "" if v is None else v


class SampleProduct(_Base):
    name: str
    price: int = 0
    category: str = ""
    description: str = ""

    @field_validator("price", mode="before")
    @classmethod
    def _price(cls, v):
        if isinstance(v, (int, float)):
            return int(v)
        digits = re.sub(r"\D", "", str(v or ""))
        return int(digits) if digits else 0


def _str_list(v):
    """LLM có thể trả null / chuỗi / list -> luôn là list[str] không rỗng phần tử."""
    if v is None:
        return []
    if isinstance(v, str):
        return [x.strip() for x in re.split(r"[,\n;]", v) if x.strip()]
    return [str(x).strip() for x in v if x is not None and str(x).strip()]


class BusinessInfo(_Base):
    """Thông tin NGHIỆP VỤ thu thập qua phỏng vấn (Planner/Developer dùng làm nội dung trang, Footer, chính sách...)."""
    target_customers: str = ""   # khách hàng mục tiêu (độ tuổi, nhu cầu, mua lẻ/sỉ)
    sales_area: str = ""         # phạm vi bán: một thành phố, toàn quốc...
    product_details: str = ""    # thông tin cần hiện trên sản phẩm: size, màu, xuất xứ, hạn dùng, bảo hành...
    ordering: str = ""           # quy trình đặt hàng / lưu ý khi đặt
    payment_methods: List[str] = Field(default_factory=list)   # trong phạm vi template: COD, chuyển khoản
    shipping: str = ""           # phí ship, khu vực giao, miễn phí ship từ bao nhiêu
    promotions: str = ""         # chương trình khuyến mãi muốn thể hiện
    policies: str = ""           # đổi trả, bảo hành, hoàn tiền
    contact: str = ""            # hotline, địa chỉ, giờ mở cửa, mạng xã hội
    admin_needs: str = ""        # chủ shop cần quản lý / theo dõi gì

    @field_validator("*", mode="before")
    @classmethod
    def _norm(cls, v, info):
        if info.field_name == "payment_methods":
            return _str_list(v)
        return "" if v is None else str(v)


class TechItem(_Base):
    layer: str
    tech: str
    purpose: str = ""


class FeatureItem(_Base):
    name: str
    description: str = ""


class OutOfScopeItem(_Base):
    item: str
    reason: str = ""
    alternative: str = ""


class ScopeDraft(_Base):
    """Phần phạm vi do LLM phân loại từ yêu cầu của user (chỉ những gì user nhắc tới)."""
    extra_features: List[FeatureItem] = Field(default_factory=list)   # sẽ làm thêm ngoài chức năng lõi
    out_of_scope: List[OutOfScopeItem] = Field(default_factory=list)  # user muốn nhưng chưa hỗ trợ

    @field_validator("extra_features", "out_of_scope", mode="before")
    @classmethod
    def _none_list(cls, v):
        return [] if v is None else v


class SolutionAnalysis(_Base):
    """Phân tích giải pháp cho user: công nghệ + phạm vi. tech_stack/core_features lấy từ manifest (code), không do LLM bịa."""
    template: str = ""
    tech_stack: List[TechItem] = Field(default_factory=list)
    core_features: List[str] = Field(default_factory=list)
    extra_features: List[FeatureItem] = Field(default_factory=list)
    out_of_scope: List[OutOfScopeItem] = Field(default_factory=list)
    limits: List[OutOfScopeItem] = Field(default_factory=list)       # giới hạn chung của template


class Spec(_Base):
    site_name: str = ""
    business_type: str = ""
    description: str = ""
    tagline: str = ""
    pages: List[str] = Field(default_factory=list)
    features: List[str] = Field(default_factory=list)       # tính năng thêm ngoài lõi (đánh giá, mã giảm giá...)
    design: DesignPref = Field(default_factory=DesignPref)
    categories: List[str] = Field(default_factory=list)
    sample_products: List[SampleProduct] = Field(default_factory=list)
    business: BusinessInfo = Field(default_factory=BusinessInfo)
    analysis: Optional[SolutionAnalysis] = None              # do code điền khi ready
    notes: str = ""

    @field_validator("site_name", "business_type", "description", "tagline", "notes", mode="before")
    @classmethod
    def _none_to_empty(cls, v):
        return "" if v is None else v

    @field_validator("pages", "features", "categories", mode="before")
    @classmethod
    def _lists(cls, v):
        return _str_list(v)

    @field_validator("design", "business", mode="before")
    @classmethod
    def _none_obj(cls, v):
        return {} if v is None else v

    @field_validator("sample_products", mode="before")
    @classmethod
    def _none_products(cls, v):
        return [] if v is None else v


def _is_empty(v) -> bool:
    return v is None or v == "" or v == [] or v == {}


def merge_spec(old: Optional[dict], new: Optional[dict]) -> dict:
    """LLM hay làm rơi trường cũ khi trả lại Spec dài. Trường mới rỗng mà bản cũ có giá trị -> giữ bản cũ.
    (Muốn xóa hẳn một mục, user sửa ở bảng Yêu cầu.)"""
    if not old:
        return dict(new or {})
    if not new:
        return dict(old)
    out = dict(new)
    for k, ov in old.items():
        nv = out.get(k)
        if isinstance(ov, dict) and isinstance(nv, dict):
            out[k] = merge_spec(ov, nv)
        elif _is_empty(nv) and not _is_empty(ov):
            out[k] = ov
    return out


class InterviewerOut(_Base):
    reply: str                                   # câu trả lời / câu hỏi tiếp theo cho user
    spec_draft: Spec                             # Spec đầy đủ đã cập nhật
    missing: List[str] = Field(default_factory=list)
    ready: bool = False                          # True -> FE hiện SpecEditor để user duyệt
    summary: str = ""                            # tóm tắt hội thoại (cache ngữ cảnh)
    scope: ScopeDraft = Field(default_factory=ScopeDraft)

    @field_validator("missing", mode="before")
    @classmethod
    def _missing(cls, v):
        return _str_list(v)

    @field_validator("scope", mode="before")
    @classmethod
    def _scope(cls, v):
        return {} if v is None else v



class RevisionIntent(_Base):
    """Phân loại hội thoại khi website đã tồn tại."""

    reply: str = ""
    action: str = "chat"
    change_request: str = ""
    spec_draft: Optional[Spec] = None
    summary: str = ""

    @field_validator(
        "reply",
        "change_request",
        "summary",
        mode="before"
    )
    @classmethod
    def _normalize_strings(cls, value):
        """LLM trả null -> chuyển thành chuỗi rỗng."""
        if value is None:
            return ""
        return str(value)

    @field_validator("action", mode="before")
    @classmethod
    def _normalize_action(cls, value):
        return (
            "revise"
            if str(value or "").strip().lower() == "revise"
            else "chat"
        )


# ---------------------------------------------------------------- PLAN
class FileTask(_Base):
    path: str
    goal: str


class ApiEndpoint(_Base):
    method: str
    path: str                                    # ví dụ /reviews/:productId
    auth: str = "public"                         # public | user | admin
    request: Any = None
    response: Any = None
    purpose: str = ""

    @field_validator("path", mode="before")
    @classmethod
    def _strip_api_prefix(cls, v):
        # LLM hay viết '/api/reviews/...'; hợp đồng luôn tính từ sau '/api' (FE đã có baseURL=/api)
        v = str(v or "").strip()
        if not v.startswith("/"):
            v = "/" + v
        if v == "/api" or v.startswith("/api/"):
            v = v[4:] or "/"
        return v


class Plan(_Base):
    summary: str = ""
    files_to_edit: List[FileTask] = Field(default_factory=list)
    files_to_add: List[FileTask] = Field(default_factory=list)
    api_contract: List[ApiEndpoint] = Field(default_factory=list)   # chỉ API MỚI (API lõi đã có sẵn)
    db_changes: List[str] = Field(default_factory=list)
    theme: dict = Field(default_factory=dict)                       # do code điền, không phải LLM

    def all_paths(self) -> List[str]:
        return [t.path for t in self.files_to_edit] + [t.path for t in self.files_to_add]


# ---------------------------------------------------------------- REPORT
class ErrorItem(_Base):
    file: str = "(chung)"
    message: str = ""


class TestCase(_Base):
    """Một ca kiểm thử chức năng. name/group viết cho chủ shop đọc; detail/file chỉ admin xem."""
    id: str
    group: str                      # "API", "Giao diện", "Dữ liệu", "Bảo mật", "Tính năng thêm"
    name: str
    status: str = "pass"            # pass | fail | warn | skip
    detail: str = ""
    file: str = ""                  # file nghi gây lỗi (để Developer sửa đúng chỗ)
    blocking: bool = True           # fail + blocking -> đưa vào vòng sửa lỗi


class Report(_Base):
    ok: bool
    errors: List[ErrorItem] = Field(default_factory=list)
    log: str = ""
    port: Optional[int] = None
    tests: List[TestCase] = Field(default_factory=list)
    summary: dict = Field(default_factory=dict)   # {"total", "pass", "fail", "warn", "skip"}

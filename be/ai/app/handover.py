"""ĐÓNG GÓI BÀN GIAO: ZIP mã nguồn web con + hướng dẫn cài đặt & sử dụng cho chủ cửa hàng.

Nội dung hướng dẫn do CODE dựng từ dữ liệu thật (Spec đã duyệt, Plan, manifest của template, route trong App.jsx),
không gọi LLM -> không bịa lệnh cài đặt hay chức năng không có.

Gói ZIP (thư mục gốc <ten-shop>/):
  - toàn bộ mã nguồn web/ api/ db/ docker-compose.yml (bỏ .env của bản preview, node_modules, dist, .git, *.log);
  - .env MỚI với mật khẩu/khóa ngẫu nhiên riêng cho bản bàn giao + .env.example;
  - HUONG_DAN.html (mở bằng trình duyệt) + HUONG_DAN.md (cùng nội dung);
  - KHOI_DONG.bat / DUNG_WEB.bat (Windows), khoi_dong.sh / dung_web.sh (macOS, Linux).
Dòng "Demo admin: ... / admin123" trên trang đăng nhập (chỉ dành cho preview) được gỡ khỏi bản bàn giao.
"""
import datetime as dt
import html
import io
import re
import secrets
import unicodedata
import zipfile
from pathlib import Path
from typing import List, Optional, Tuple

from .qa.ui_suite import route_map
from .schemas import Plan, Spec
from .skills import registry
from .tools import list_files

DEFAULT_PORT = 8080
_SKIP_NAME = re.compile(r"(^|/)(\.env(\.[^/]*)?|[^/]*\.log)$")
_DEMO_HINT = re.compile(r"^[ \t]*<p\b[^\n]*Demo admin:[^\n]*</p>[ \t]*\r?\n", re.M)

_PAGE_LABELS = {
    "/": "Trang chủ", "/products": "Danh sách sản phẩm (lọc theo danh mục, tìm kiếm)",
    "/products/:id": "Chi tiết sản phẩm", "/cart": "Giỏ hàng", "/checkout": "Thanh toán / đặt hàng",
    "/login": "Đăng nhập / đăng ký", "/admin": "Quản trị: thống kê", "/admin/products": "Quản trị: sản phẩm",
    "/admin/orders": "Quản trị: đơn hàng",
}
_BIZ_LABELS = [
    ("target_customers", "Khách hàng mục tiêu"), ("sales_area", "Khu vực bán"),
    ("product_details", "Thông tin trên sản phẩm"), ("payment_methods", "Thanh toán"),
    ("shipping", "Giao hàng"), ("ordering", "Lưu ý đặt hàng"), ("promotions", "Khuyến mãi"),
    ("policies", "Đổi trả / bảo hành"), ("contact", "Liên hệ"), ("admin_needs", "Nhu cầu quản lý"),
]


# ------------------------------------------------------------------ tiện ích
def slugify(text: str, fallback: str = "website") -> str:
    s = unicodedata.normalize("NFKD", (text or "").replace("đ", "d").replace("Đ", "D"))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:40].strip("-")
    return s or fallback


def _supports_admin_env(project_dir: Path) -> bool:
    """Template mới cho đặt tài khoản quản trị qua .env; project cũ thì vẫn là tài khoản mặc định."""
    try:
        return ("ADMIN_PASSWORD" in (project_dir / "api/server.js").read_text(encoding="utf-8")
                and "ADMIN_PASSWORD" in (project_dir / "docker-compose.yml").read_text(encoding="utf-8"))
    except OSError:
        return False


def _norm(t: str) -> str:
    return re.sub(r"\s+", " ", str(t or "").lower()).strip()


class Info:
    """Mọi dữ liệu cần cho hướng dẫn, gom một chỗ."""

    def __init__(self, project_dir: Path, spec: Optional[dict], plan: Optional[dict], files: Optional[List[dict]],
                 template: str):
        self.dir = project_dir
        self.spec = Spec.model_validate(spec) if spec else Spec()
        self.plan = Plan.model_validate(plan) if plan else None
        self.files = files or []
        try:
            self.profile = registry.load_template_meta(template)["manifest"].get("profile") or {}
        except Exception:  # noqa: BLE001  (template không còn: vẫn xuất được, chỉ thiếu phần mô tả)
            self.profile = {}
        self.name = self.spec.site_name or "Website bán hàng"
        self.slug = slugify(self.spec.site_name)
        self.date = dt.date.today()
        self.port = DEFAULT_PORT
        self.admin_env = _supports_admin_env(project_dir)
        self.admin_email = "admin@shop.local"
        self.admin_password = (secrets.token_urlsafe(9) if self.admin_env else "admin123")
        self.db_pass = secrets.token_hex(12)
        self.jwt = secrets.token_hex(32)

    @property
    def url(self) -> str:
        return f"http://localhost:{self.port}"


# ------------------------------------------------------------------ nội dung hướng dẫn (khối trung tính -> md/html)
# Khối: ("p", str) ("ul", [str]) ("ol", [str]) ("code", str) ("table", [hdr], [[cell]]) ("note", str) ("warn", str)
_STEM_LABELS = {
    "about": "Giới thiệu", "contact": "Liên hệ", "myorders": "Đơn hàng của tôi", "orders": "Đơn hàng của tôi",
    "orderhistory": "Đơn hàng của tôi", "wishlist": "Sản phẩm yêu thích", "favorites": "Sản phẩm yêu thích",
    "blog": "Bài viết", "news": "Tin tức", "faq": "Câu hỏi thường gặp", "compare": "So sánh sản phẩm",
    "profile": "Tài khoản của tôi", "account": "Tài khoản của tôi", "policy": "Chính sách", "policies": "Chính sách",
    "coupons": "Mã giảm giá", "reviews": "Đánh giá",
}


def _goal_label(goal: str) -> str:
    """'Trang 'Đơn hàng của tôi': yêu cầu đăng nhập...' -> 'Đơn hàng của tôi'."""
    g = re.split(r"[:.(\n]", goal or "", maxsplit=1)[0].strip()
    m = re.search(r"['\"“]([^'\"”]{3,60})['\"”]", g)
    g = m.group(1) if m else re.sub(r"^(Trang|Tạo trang|Thêm trang|Component)\s+", "", g, flags=re.I)
    return g[:60] if 2 < len(g) <= 60 else ""


def _pages(info: Info) -> List[Tuple[str, str, str]]:
    goals = {t.path: t.goal for t in (info.plan.files_to_add + info.plan.files_to_edit)} if info.plan else {}
    out = []
    for path, file, admin in route_map(info.dir):
        stem = re.sub(r"[^a-z]", "", Path(file).stem.lower())
        label = (_PAGE_LABELS.get(path) or _STEM_LABELS.get(stem) or _goal_label(goals.get(file, ""))
                 or Path(file).stem)
        if admin and not label.lower().startswith("quản trị"):
            label = "Quản trị: " + label
        example = re.sub(r":\w+", "1", path)
        out.append((label, info.url + example, "Chủ shop" if admin else "Khách hàng"))
    return out


def sections(info: Info) -> List[Tuple[str, list]]:
    s, a, prof = info.spec, info.spec.analysis, info.profile
    secs: List[Tuple[str, list]] = []

    # 1. Giới thiệu
    intro = [("p", f"Đây là mã nguồn đầy đủ của website **{info.name}**"
                   + (f" ({s.tagline})" if s.tagline else "") + ", kèm hướng dẫn cài đặt và sử dụng.")]
    if s.description:
        intro.append(("p", s.description))
    facts = [f"Mặt hàng: {s.business_type}" if s.business_type else "",
             f"Danh mục: {', '.join(s.categories)}" if s.categories else "",
             f"Ngày xuất bản: {info.date.strftime('%d/%m/%Y')}"]
    intro.append(("ul", [f for f in facts if f]))
    intro.append(("note", f"Cài nhanh: cài Docker Desktop, giải nén, chạy KHOI_DONG.bat (Windows) hoặc khoi_dong.sh "
                          f"(macOS/Linux), rồi mở {info.url}. Chi tiết ở mục 3."))
    secs.append(("1. Giới thiệu", intro))

    # 2. Website gồm những gì
    body = []
    tech = (a.tech_stack if a and a.tech_stack else None) or prof.get("tech_stack") or []
    if tech:
        rows = [[t.layer, t.tech, t.purpose] if hasattr(t, "layer") else [t["layer"], t["tech"], t.get("purpose", "")]
                for t in tech]
        body += [("p", "**Công nghệ sử dụng**"), ("table", ["Thành phần", "Công nghệ", "Vai trò"], rows)]
    core = (a.core_features if a and a.core_features else None) or prof.get("core_features") or []
    if core:
        body += [("p", "**Chức năng có sẵn**"), ("ul", list(core))]
    extra = [f"{f.name}" + (f": {f.description}" if f.description else "") for f in (a.extra_features if a else [])]
    if not extra:
        # Spec cũ (chưa có phần phân tích): bỏ mục trùng chức năng có sẵn hoặc thuộc phần chưa hỗ trợ
        known = [_norm(x) for x in list(core) + [x["item"] for x in prof.get("limits", [])]]
        extra = [f for f in s.features if _norm(f) and not any(_norm(f) in k for k in known)]
    if extra:
        body += [("p", "**Chức năng làm thêm theo yêu cầu của bạn**"), ("ul", extra)]
    pages = _pages(info)
    if pages:
        body += [("p", "**Các trang của website** (sau khi cài đặt trên máy của bạn)"),
                 ("table", ["Trang", "Địa chỉ", "Ai dùng"], [list(p) for p in pages])]
    limits = [f"{o.item}" + (f": {o.reason}" if o.reason else "") + (f" (thay thế: {o.alternative})" if o.alternative else "")
              for o in ((a.out_of_scope if a else []) or [])]
    limits += [f"{x['item']} (thay thế: {x.get('alternative', '')})" for x in prof.get("limits", [])
               if not any(x["item"] in l for l in limits)]
    if limits:
        body += [("p", "**Chưa có trong phiên bản này**"), ("ul", limits)]
    secs.append(("2. Website gồm những gì", body))

    # 3. Cài đặt
    run_win, run_unix = "KHOI_DONG.bat", "./khoi_dong.sh"
    secs.append(("3. Cài đặt và chạy website trên máy tính", [
        ("p", "**Cần chuẩn bị:** máy tính Windows 10/11, macOS hoặc Linux; RAM từ 4 GB; ổ đĩa trống từ 5 GB; "
              "có Internet ở lần chạy đầu (để tải các thành phần)."),
        ("ol", [
            "Cài **Docker Desktop** tại https://www.docker.com/products/docker-desktop/ rồi mở Docker Desktop lên, "
            "chờ biểu tượng cá voi báo đang chạy (Running). Trên Linux có thể cài Docker Engine kèm Docker Compose.",
            "Giải nén file ZIP này ra một thư mục, ví dụ Desktop. Bạn sẽ thấy thư mục "
            f"`{info.slug}` chứa file HUONG_DAN.html này.",
            f"Khởi động website: **Windows** bấm đúp `{run_win}`. **macOS / Linux** mở Terminal tại thư mục đó và chạy "
            f"`{run_unix}`. Lần đầu mất khoảng 3 đến 10 phút để tải và dựng website; các lần sau chỉ vài chục giây.",
            f"Mở trình duyệt vào **{info.url}**. Nếu trang chưa hiện, chờ thêm 1 phút rồi tải lại.",
        ]),
        ("p", "Nếu muốn tự gõ lệnh, mở Terminal / PowerShell tại thư mục website:"),
        ("code", "docker compose up -d --build     # khởi động (lần đầu sẽ dựng website)\n"
                 "docker compose stop              # tắt website, GIỮ NGUYÊN dữ liệu\n"
                 "docker compose start             # bật lại nhanh\n"
                 "docker compose logs -f api       # xem nhật ký máy chủ khi có lỗi\n"
                 "docker compose down -v           # XÓA website và TOÀN BỘ dữ liệu (cẩn thận)"),
        ("p", "**Tắt website:** bấm đúp `DUNG_WEB.bat` (Windows) hoặc chạy `./dung_web.sh`. Dữ liệu sản phẩm, "
              "đơn hàng, khách hàng được giữ lại cho lần bật sau."),
        ("p", "**File cấu hình `.env`** (đã tạo sẵn với mật khẩu ngẫu nhiên riêng cho bạn):"),
        ("table", ["Dòng", "Ý nghĩa"], [
            ["PORT_WEB", f"Cổng của website (mặc định {info.port}). Đổi nếu cổng này bị ứng dụng khác dùng."],
            ["DB_ROOT_PASS", "Mật khẩu cơ sở dữ liệu."],
            ["JWT_SECRET", "Khóa bảo vệ phiên đăng nhập của khách."],
            ["ADMIN_EMAIL / ADMIN_PASSWORD", "Tài khoản quản trị tạo ở lần chạy đầu tiên."] if info.admin_env
            else ["(không có)", "Tài khoản quản trị dùng mặc định, xem mục 4.2."],
        ]),
        ("warn", "Không gửi file `.env` cho người khác và không đưa lên mạng: file này chứa mật khẩu của website. "
                 "Muốn đổi mật khẩu, sửa `.env` TRƯỚC lần chạy đầu tiên (đổi sau khi đã có dữ liệu thì phải xóa dữ liệu "
                 "bằng `docker compose down -v` rồi chạy lại)."),
        ("p", "**Đưa website lên Internet:** thuê một máy chủ (VPS) chạy Linux, cài Docker, chép thư mục này lên và chạy "
              "`docker compose up -d --build`. Sau đó trỏ tên miền về máy chủ và nên cài HTTPS (ví dụ dùng Nginx Proxy "
              "Manager hoặc Caddy). Bước này nên nhờ người có kinh nghiệm quản trị máy chủ hỗ trợ."),
    ]))

    # 4. Sử dụng
    cust = [
        "Xem sản phẩm ở trang chủ hoặc trang Sản phẩm; lọc theo danh mục, gõ tên để tìm kiếm.",
        "Bấm vào sản phẩm để xem chi tiết, chọn số lượng rồi bấm **Thêm vào giỏ**.",
        "Khách cần **đăng ký / đăng nhập** (bằng email) trước khi mua.",
        "Vào **Giỏ hàng** để đổi số lượng hoặc xóa sản phẩm, rồi bấm thanh toán.",
        "Nhập địa chỉ, số điện thoại, chọn **thanh toán khi nhận hàng (COD)** hoặc **chuyển khoản**, bấm **Đặt hàng**.",
        "Nếu chọn chuyển khoản: sau khi chuyển tiền, khách bấm **Tôi đã chuyển khoản** để báo cho shop.",
    ]
    if extra:
        cust.append("Các chức năng làm thêm: " + "; ".join(f.split(":")[0] for f in extra) + ".")
    admin_login = (f"Đăng nhập tại {info.url}/login bằng email `{info.admin_email}` và mật khẩu `{info.admin_password}` "
                   f"(lấy từ ADMIN_EMAIL / ADMIN_PASSWORD trong `.env`), rồi vào {info.url}/admin.")
    admin = [
        admin_login,
        "**Thống kê:** xem số sản phẩm, số đơn hàng, doanh thu đã thanh toán.",
        "**Quản lý sản phẩm:** thêm, sửa, xóa; nhập tên, giá, mô tả, tồn kho, danh mục. Ảnh sản phẩm là đường link (URL): "
        "tải ảnh lên Google Drive / Facebook / trang lưu ảnh rồi dán link ảnh vào.",
        "**Quản lý đơn hàng:** xem đơn mới, đổi trạng thái: chờ xác nhận, đã xác nhận, đang giao, hoàn tất hoặc hủy. "
        "Với đơn chuyển khoản, kiểm tra tài khoản ngân hàng rồi xác nhận đã nhận tiền.",
        "Website đang có sẵn sản phẩm mẫu; bạn sửa giá, ảnh, mô tả cho đúng hàng thật hoặc xóa đi trước khi bán.",
    ]
    use = [("p", "**4.1. Dành cho khách mua hàng**"), ("ol", cust), ("p", "**4.2. Dành cho chủ cửa hàng**"), ("ol", admin)]
    if not info.admin_env:
        use.append(("warn", "Phiên bản này dùng tài khoản quản trị mặc định `admin@shop.local` / `admin123`. "
                            "Đừng đưa website lên Internet khi chưa đổi mật khẩu này (nhờ người hỗ trợ kỹ thuật)."))
    biz = s.business
    rows = []
    for key, label in _BIZ_LABELS:
        v = getattr(biz, key)
        v = ", ".join(v) if isinstance(v, list) else v
        if v and v.strip():
            rows.append([label, v])
    if rows:
        use += [("p", "**4.3. Thông tin cửa hàng đã đưa vào website** (lấy từ buổi trao đổi với trợ lý)"),
                ("table", ["Mục", "Nội dung"], rows)]
    secs.append(("4. Hướng dẫn sử dụng", use))

    # 5. Sự cố thường gặp
    secs.append(("5. Xử lý sự cố thường gặp", [("table", ["Hiện tượng", "Cách xử lý"], [
        ["Báo lỗi không tìm thấy lệnh docker", "Docker Desktop chưa được cài hoặc chưa mở. Mở Docker Desktop, chờ Running rồi chạy lại."],
        ["Báo cổng đang được dùng (port is already allocated)", f"Mở `.env`, đổi PORT_WEB={info.port} thành số khác (ví dụ 8090), "
                                                              "chạy lại và mở địa chỉ với cổng mới."],
        [f"Mở {info.url} không thấy gì", "Lần đầu cần vài phút. Chờ 1 đến 2 phút rồi tải lại; xem `docker compose ps` để biết thành phần nào chưa chạy."],
        ["Trang hiện nhưng không có sản phẩm / báo lỗi", "Chạy `docker compose logs api db` và gửi nội dung cho người hỗ trợ kỹ thuật."],
        ["Quên mật khẩu quản trị", "Xem ADMIN_PASSWORD trong file `.env`." if info.admin_env else "Tài khoản mặc định: admin@shop.local / admin123."],
        ["Muốn làm lại từ đầu (xóa hết dữ liệu)", "Chạy `docker compose down -v` rồi khởi động lại."],
    ])]))

    # 6. Dành cho lập trình viên
    dev = [("ul", [
        "`web/`: giao diện React 18 + Vite (trang ở `web/src/pages`, màu và font ở `web/src/theme`).",
        "`api/`: máy chủ Node.js 20 + Express; API lõi ở `api/routes`, API làm thêm ở `api/routes/custom` "
        "(tự gắn vào /api/<tên-file>).",
        "`db/`: MySQL 8; `01_init.sql` bảng lõi, `02_extra.sql` bảng làm thêm, `03_seed.sql` dữ liệu mẫu "
        "(chỉ chạy khi cơ sở dữ liệu còn trống).",
        "`docker-compose.yml`: gồm 3 dịch vụ db, api, web (nginx chuyển /api sang api).",
    ])]
    changed = [f["path"] for f in info.files if f.get("kind") in ("generated", "edited")]
    if changed:
        dev += [("p", "File do trợ lý AI viết mới hoặc chỉnh sửa so với khung gốc:"), ("ul", [f"`{p}`" for p in changed[:60]])]
    if info.plan and info.plan.api_contract:
        dev += [("p", "API làm thêm (đường dẫn sau /api):"),
                ("table", ["Phương thức", "Đường dẫn", "Quyền", "Mục đích"],
                 [[e.method, e.path, e.auth, e.purpose] for e in info.plan.api_contract])]
    secs.append(("6. Dành cho lập trình viên", dev))
    return secs


# ------------------------------------------------------------------ render
def render_md(info: Info, secs) -> str:
    out = [f"# Hướng dẫn cài đặt và sử dụng website {info.name}", ""]
    for title, blocks in secs:
        out += [f"## {title}", ""]
        for b in blocks:
            kind = b[0]
            if kind == "p":
                out += [b[1], ""]
            elif kind in ("ul", "ol"):
                out += [(f"{i}. " if kind == "ol" else "- ") + x for i, x in enumerate(b[1], 1)] + [""]
            elif kind == "code":
                out += ["```", b[1], "```", ""]
            elif kind == "table":
                hdr, rows = b[1], b[2]
                cell = lambda c: str(c).replace("|", "\\|").replace("\n", " ")  # noqa: E731
                out += ["| " + " | ".join(hdr) + " |", "|" + "---|" * len(hdr)]
                out += ["| " + " | ".join(cell(c) for c in r) + " |" for r in rows] + [""]
            elif kind in ("note", "warn"):
                out += [f"> {'**Lưu ý:** ' if kind == 'warn' else ''}{b[1]}", ""]
    return "\n".join(out)


def _h(t: str) -> str:
    t = html.escape(str(t))
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    return re.sub(r"(https?://[^\s<,)]*[^\s<,).])", r'<a href="\1">\1</a>', t)   # không ăn dấu chấm cuối câu


_CSS = """body{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;max-width:900px;margin:0 auto;padding:24px 20px 60px;
color:#0f172a;line-height:1.6}h1{font-size:26px;border-bottom:3px solid #2563eb;padding-bottom:8px}h2{margin-top:34px;font-size:20px;
color:#1e3a8a}table{border-collapse:collapse;width:100%;margin:8px 0 14px;font-size:14px}th,td{border:1px solid #cbd5e1;padding:7px 9px;
text-align:left;vertical-align:top}th{background:#eff6ff}code{background:#f1f5f9;padding:1px 5px;border-radius:4px;font-size:13px}
pre{background:#0f172a;color:#e2e8f0;padding:12px 14px;border-radius:8px;overflow:auto;font-size:13px}.note{background:#ecfdf5;
border-left:4px solid #059669;padding:10px 14px;border-radius:6px}.warn{background:#fef2f2;border-left:4px solid #b91c1c;padding:10px 14px;
border-radius:6px}nav{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 16px}li{margin:4px 0}
@media print{nav{display:none}a{color:inherit}}"""


def render_html(info: Info, secs) -> str:
    out = [f"<!DOCTYPE html><html lang='vi'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
           f"<title>Hướng dẫn - {html.escape(info.name)}</title><style>{_CSS}</style></head><body>",
           f"<h1>Hướng dẫn cài đặt và sử dụng website {html.escape(info.name)}</h1>",
           "<nav><b>Mục lục</b><ol>" + "".join(f"<li><a href='#s{i}'>{html.escape(t.split('. ', 1)[-1])}</a></li>"
                                               for i, (t, _) in enumerate(secs, 1)) + "</ol></nav>"]
    for i, (title, blocks) in enumerate(secs, 1):
        out.append(f"<h2 id='s{i}'>{html.escape(title)}</h2>")
        for b in blocks:
            kind = b[0]
            if kind == "p":
                out.append(f"<p>{_h(b[1])}</p>")
            elif kind in ("ul", "ol"):
                out.append(f"<{kind}>" + "".join(f"<li>{_h(x)}</li>" for x in b[1]) + f"</{kind}>")
            elif kind == "code":
                out.append(f"<pre>{html.escape(b[1])}</pre>")
            elif kind == "table":
                out.append("<table><tr>" + "".join(f"<th>{_h(c)}</th>" for c in b[1]) + "</tr>"
                           + "".join("<tr>" + "".join(f"<td>{_h(c)}</td>" for c in r) + "</tr>" for r in b[2]) + "</table>")
            elif kind in ("note", "warn"):
                out.append(f"<p class='{kind}'>{_h(b[1])}</p>")
    out.append(f"<p style='color:#64748b;font-size:13px;margin-top:40px'>Xuất ngày {info.date.strftime('%d/%m/%Y')}.</p></body></html>")
    return "\n".join(out)


# ------------------------------------------------------------------ file đi kèm
def _env(info: Info, example: bool = False) -> str:
    v = (lambda real, ph: ph if example else real)
    lines = [
        "# Cấu hình website. KHÔNG chia sẻ file .env (chứa mật khẩu).",
        f"COMPOSE_PROJECT_NAME={info.slug.replace('-', '_')}",
        f"PORT_WEB={info.port}",
        f"DB_ROOT_PASS={v(info.db_pass, 'doi-mat-khau-co-so-du-lieu')}",
        "DB_NAME=shop",
        f"JWT_SECRET={v(info.jwt, 'chuoi-ngau-nhien-dai-it-nhat-32-ky-tu')}",
    ]
    if info.admin_env:
        lines += [f"ADMIN_EMAIL={info.admin_email}", f"ADMIN_PASSWORD={v(info.admin_password, 'doi-mat-khau-quan-tri')}"]
    return "\n".join(lines) + "\n"


def _scripts(info: Info) -> dict:
    """Script khởi động/tắt. Cổng đọc từ .env (PORT_WEB) lúc chạy, nên đổi cổng trong .env là đủ."""
    d = info.port
    return {
        "KHOI_DONG.bat": "\r\n".join([
            "@echo off", "chcp 65001 >nul", 'cd /d "%~dp0"', f"set PORT={d}",
            'for /f "tokens=2 delims==" %%a in (\'findstr /b "PORT_WEB=" .env\') do set PORT=%%a',
            "echo Dang khoi dong website (lan dau mat vai phut)...",
            "docker compose up -d --build",
            "if errorlevel 1 (echo. & echo Khong khoi dong duoc. Hay mo Docker Desktop roi chay lai. & pause & exit /b 1)",
            "echo Website: http://localhost:%PORT%", "timeout /t 5 >nul", "start http://localhost:%PORT%", "pause", ""]),
        "DUNG_WEB.bat": "\r\n".join(["@echo off", 'cd /d "%~dp0"', "docker compose stop",
                                     "echo Da tat website. Du lieu van duoc giu lai.", "pause", ""]),
        "khoi_dong.sh": "\n".join([
            "#!/usr/bin/env sh", 'cd "$(dirname "$0")" || exit 1',
            f'PORT=$(grep -E "^PORT_WEB=" .env 2>/dev/null | cut -d= -f2); PORT=${{PORT:-{d}}}',
            'echo "Đang khởi động website (lần đầu mất vài phút)..."',
            'docker compose up -d --build || { echo "Không khởi động được. Hãy mở Docker rồi chạy lại."; exit 1; }',
            'echo "Website: http://localhost:$PORT"',
            '(command -v xdg-open >/dev/null && xdg-open "http://localhost:$PORT") || '
            '(command -v open >/dev/null && open "http://localhost:$PORT") || true', ""]),
        "dung_web.sh": "\n".join(["#!/usr/bin/env sh", 'cd "$(dirname "$0")" || exit 1', "docker compose stop",
                                  'echo "Đã tắt website. Dữ liệu vẫn được giữ lại."', ""]),
    }


# ------------------------------------------------------------------ đóng gói
def build_package(project_dir: Path, spec: Optional[dict] = None, plan: Optional[dict] = None,
                  files: Optional[List[dict]] = None, template: str = "ecommerce_basic") -> Tuple[str, bytes]:
    info = Info(project_dir, spec, plan, files, template)
    secs = sections(info)
    root = info.slug
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        def add_text(rel: str, text: str, mode: int = 0o644):
            zi = zipfile.ZipInfo(f"{root}/{rel}", date_time=dt.datetime.now().timetuple()[:6])
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = (0o100000 | mode) << 16
            z.writestr(zi, text.encode("utf-8"))

        for rel in list_files(project_dir):
            if _SKIP_NAME.search(rel):
                continue                                        # .env của preview, log
            p = project_dir / rel
            if rel.startswith("web/src/") and rel.endswith((".jsx", ".js")):
                text = p.read_text(encoding="utf-8")
                cleaned = _DEMO_HINT.sub("", text)              # gỡ gợi ý tài khoản demo khỏi bản bàn giao
                if cleaned != text:
                    add_text(rel, cleaned)
                    continue
            z.write(p, f"{root}/{rel}")
        add_text(".env", _env(info), 0o600)
        add_text(".env.example", _env(info, example=True))
        add_text("HUONG_DAN.md", render_md(info, secs))
        add_text("HUONG_DAN.html", render_html(info, secs))
        for name, text in _scripts(info).items():
            add_text(name, text, 0o755 if name.endswith(".sh") else 0o644)
    return f"{info.slug}_{info.date.isoformat()}.zip", buf.getvalue()

"""Kiểm thử GIAO DIỆN bằng trình duyệt thật (Playwright + Chromium headless) trên web con đang chạy.

Bắt những lỗi mà build và API không thấy:
  - trang trắng / React crash khi render (lỗi JS lúc chạy),
  - trang gọi API bị lỗi máy chủ,
  - nút bấm không có tác dụng (Thêm vào giỏ, Đặt hàng, Đăng nhập),
  - trang quản trị đẩy chủ shop ra ngoài.

Phiên đăng nhập được nạp sẵn vào localStorage (token/user, đúng như AuthContext của template).
Mọi request ra ngoài web con (ảnh picsum, Google Fonts) bị chặn để kết quả ổn định khi mạng chậm.
"""
import json
import os
import re
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from urllib.parse import urlparse

from .api_suite import QaContext
from .common import Http, Recorder, as_list, body

G_UI = "Giao diện"
G_FLOW = "Thao tác người dùng"
PAGE_TIMEOUT = int(os.getenv("QA_PAGE_TIMEOUT_MS", "20000"))
_IGNORED_CONSOLE = re.compile(r"Failed to load resource|net::ERR_|favicon|ERR_BLOCKED|Download the React DevTools", re.I)
_SKIP_COMPONENTS = {"AdminOnly", "Navigate", "RequireAuth", "ProtectedRoute", "PrivateRoute", "Layout", "Outlet"}


# ------------------------------------------------------------------ bản đồ route -> file trang (đọc App.jsx)
def route_map(project_dir: Path) -> List[Tuple[str, str, bool]]:
    """[(path, file, cần_admin)] lấy từ <Route path=... element={...}> trong web/src/App.jsx."""
    app = project_dir / "web/src/App.jsx"
    if not app.is_file():
        return []
    src = app.read_text(encoding="utf-8")
    imports = {m.group(1): m.group(2) for m in
               re.finditer(r"import\s+(\w+)\s+from\s+['\"](\.{1,2}/[^'\"]+)['\"]", src)}
    out = []
    for m in re.finditer(r"<Route\s+[^>]*?path=[\"']([^\"']+)[\"'][^>]*?element=\{(.*?)\}\s*/?>", src, re.S):
        path, element = m.group(1), m.group(2)
        if path == "*":
            continue
        comps = [c for c in re.findall(r"<(\w+)", element) if c not in _SKIP_COMPONENTS]
        comp = next((c for c in comps if c in imports), None)
        if not comp:
            continue
        rel = (Path("web/src") / imports[comp]).as_posix()
        rel = os.path.normpath(rel).replace("\\", "/")
        if not re.search(r"\.(jsx?|tsx?)$", rel):
            rel = next((rel + e for e in (".jsx", ".js", ".tsx") if (project_dir / (rel + e)).is_file()), rel + ".jsx")
        need_admin = "AdminOnly" in element or path.startswith("/admin")
        out.append((path, rel, need_admin))
    return out


def _api_file(url: str) -> str:
    seg = (urlparse(url).path.split("/api/", 1)[-1].split("/") or [""])[0]
    core = {"auth", "categories", "products", "cart", "orders", "payments"}
    return f"api/routes/{seg}.js" if seg in core else f"api/routes/custom/{seg}.js"


class _Session:
    """Một context trình duyệt có (hoặc không) phiên đăng nhập."""

    def __init__(self, browser, base: str, auth: Optional[dict]):
        self.base = base
        self.ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="vi-VN")
        host = urlparse(base).netloc
        self.ctx.route("**/*", lambda route: route.continue_() if urlparse(route.request.url).netloc == host
                       else route.abort())
        if auth and auth.get("token"):
            user = auth.get("user") or {"email": auth.get("email"), "role": auth.get("role", "customer")}
            self.ctx.add_init_script(
                f"try{{localStorage.setItem('token',{json.dumps(auth['token'])});"
                f"localStorage.setItem('user',{json.dumps(json.dumps(user))});}}catch(e){{}}")
        self.page = self.ctx.new_page()
        self.page.set_default_timeout(PAGE_TIMEOUT)
        self.errors: List[str] = []
        self.console: List[str] = []
        self.bad_api: List[Tuple[str, int]] = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)[:400]))
        self.page.on("console", lambda m: m.type == "error" and not _IGNORED_CONSOLE.search(m.text)
                     and self.console.append(m.text[:300]))
        self.page.on("response", lambda r: "/api/" in r.url and r.status >= 500 and self.bad_api.append((r.url, r.status)))

    def reset(self):
        self.errors.clear(); self.console.clear(); self.bad_api.clear()

    def open(self, path: str):
        self.reset()
        try:
            self.page.goto(self.base + path, wait_until="load")
        except Exception:  # noqa: BLE001  (load chậm: vẫn kiểm tra trạng thái hiện có)
            pass
        try:
            self.page.wait_for_load_state("networkidle", timeout=6000)
        except Exception:  # noqa: BLE001
            pass
        self.page.wait_for_timeout(500)

    def root_text(self) -> str:
        try:
            return self.page.evaluate("() => (document.getElementById('root')||document.body).innerText || ''")
        except Exception:  # noqa: BLE001
            return ""

    def close(self):
        try:
            self.ctx.close()
        except Exception:  # noqa: BLE001
            pass


def _check_page(rec: Recorder, s: _Session, path: str, file: str, need_admin: bool, label: str) -> None:
    s.open(path)
    tid = "ui.page." + (path.strip("/").replace("/", ".") or "home")
    text = s.root_text().strip()
    final = urlparse(s.page.url).path
    if s.errors:
        rec.fail(tid, G_UI, f"Mở trang {label}", f"Lỗi JavaScript khi hiển thị {path}: {s.errors[0]}", file)
    elif len(text) < 15:
        rec.fail(tid, G_UI, f"Mở trang {label}", f"Trang {path} hiển thị trống (không có nội dung)", file)
    elif need_admin and not final.startswith("/admin"):
        rec.fail(tid, G_UI, f"Mở trang {label}", f"Chủ shop đã đăng nhập nhưng {path} chuyển sang {final}", file)
    elif s.bad_api:
        url, st = s.bad_api[0]
        rec.fail(tid, G_UI, f"Mở trang {label}", f"Trang {path} gọi {urlparse(url).path} lỗi máy chủ HTTP {st}",
                 _api_file(url))
    elif s.console:
        rec.warn(tid, G_UI, f"Mở trang {label}", f"Cảnh báo trong console: {s.console[0]}", file)
    else:
        rec.ok(tid, G_UI, f"Mở trang {label}")


_LABELS = {"/": "chủ", "/products": "danh sách sản phẩm", "/products/:id": "chi tiết sản phẩm", "/cart": "giỏ hàng",
           "/checkout": "thanh toán", "/login": "đăng nhập", "/admin": "quản trị", "/admin/products": "quản lý sản phẩm",
           "/admin/orders": "quản lý đơn hàng"}


def _cart_qty(ctx: QaContext) -> int:
    items = as_list(body(Http(ctx.base, ctx.customer["token"]).get("/api/cart")))
    return sum(int(i.get("quantity") or 0) for i in items if isinstance(i, dict))


def _orders_count(ctx: QaContext) -> int:
    return len(as_list(body(Http(ctx.base, ctx.customer["token"]).get("/api/orders"))))


def _flow_login(rec: Recorder, browser, ctx: QaContext, file: str) -> None:
    s = _Session(browser, ctx.base, None)
    try:
        s.open("/login")
        p = s.page
        p.locator("input[type=email], input[name=email]").first.fill(ctx.customer["email"])
        p.locator("input[type=password]").first.fill(ctx.customer["password"])
        p.locator("input[type=password]").first.press("Enter")
        p.wait_for_function("() => !!localStorage.getItem('token')", timeout=8000)
        rec.ok("ui.flow.login", G_FLOW, "Đăng nhập trên giao diện")
    except Exception as e:  # noqa: BLE001
        rec.fail("ui.flow.login", G_FLOW, "Đăng nhập trên giao diện",
                 f"Điền email/mật khẩu rồi bấm đăng nhập nhưng không lưu được phiên ({type(e).__name__}). "
                 f"Lỗi JS: {s.errors[:1]}", file)
    finally:
        s.close()


def _flow_add_to_cart(rec: Recorder, browser, ctx: QaContext, file: str) -> None:
    http = Http(ctx.base, ctx.customer["token"])
    for it in as_list(body(http.get("/api/cart"))):
        if isinstance(it, dict) and it.get("product_id") is not None:
            http.delete(f"/api/cart/{it['product_id']}")
    s = _Session(browser, ctx.base, ctx.customer)
    try:
        s.open(f"/products/{ctx.product_id}")
        btn = s.page.get_by_role("button", name=re.compile(r"thêm.{0,10}giỏ|vào giỏ|mua ngay|đặt mua|chọn mua|add to cart", re.I)).first
        if btn.count() == 0:
            rec.warn("ui.flow.add_to_cart", G_FLOW, "Bấm nút Thêm vào giỏ ở trang sản phẩm",
                     "Không nhận ra nút 'Thêm vào giỏ' / 'Mua ngay' trên trang chi tiết sản phẩm", file)
            return
        btn.click()
        s.page.wait_for_timeout(2500)
        qty = _cart_qty(ctx)
        if qty > 0:
            rec.ok("ui.flow.add_to_cart", G_FLOW, "Bấm nút Thêm vào giỏ ở trang sản phẩm")
        else:
            rec.fail("ui.flow.add_to_cart", G_FLOW, "Bấm nút Thêm vào giỏ ở trang sản phẩm",
                     f"Đã bấm nút nhưng giỏ hàng vẫn trống. Lỗi JS: {s.errors[:1]}; API lỗi: {s.bad_api[:1]}", file)
    finally:
        s.close()


def _flow_checkout(rec: Recorder, browser, ctx: QaContext, file: str) -> None:
    http = Http(ctx.base, ctx.customer["token"])
    if _cart_qty(ctx) == 0:
        http.post("/api/cart", json={"product_id": ctx.product_id, "quantity": 1})
    before = _orders_count(ctx)
    s = _Session(browser, ctx.base, ctx.customer)
    try:
        s.open("/checkout")
        p = s.page
        fields = p.locator("form input:visible, form textarea:visible")
        for i in range(fields.count()):
            f = fields.nth(i)
            typ = (f.get_attribute("type") or "text").lower()
            if typ not in ("text", "tel", "email", "") or not f.is_enabled() or f.input_value():
                continue
            hint = " ".join(filter(None, [f.get_attribute("name"), f.get_attribute("placeholder"),
                                          f.get_attribute("id")])).lower()
            f.fill("0900000000" if typ == "tel" or re.search(r"phone|điện thoại|sđt|sdt", hint)
                   else "qa@autotest.local" if typ == "email" else "1 Đường Kiểm Thử, Quận 1")
        btn = p.get_by_role("button", name=re.compile(r"đặt hàng|xác nhận|thanh toán|order|hoàn tất", re.I)).last
        if btn.count() == 0:
            rec.warn("ui.flow.checkout", G_FLOW, "Điền thông tin và bấm Đặt hàng",
                     "Không nhận ra nút 'Đặt hàng' trên trang thanh toán", file)
            return
        btn.click()
        p.wait_for_timeout(3000)
        after = _orders_count(ctx)
        if after > before:
            rec.ok("ui.flow.checkout", G_FLOW, "Điền thông tin và bấm Đặt hàng")
        else:
            rec.fail("ui.flow.checkout", G_FLOW, "Điền thông tin và bấm Đặt hàng",
                     f"Đã điền form và bấm Đặt hàng nhưng không có đơn mới. Lỗi JS: {s.errors[:1]}; "
                     f"API lỗi: {s.bad_api[:1]}; chữ trên trang: {s.root_text()[:200]!r}", file)
    finally:
        s.close()


def run_ui_suite(project_dir: Path, ctx: QaContext, rec: Recorder) -> None:
    if os.getenv("QA_BROWSER", "1") == "0":
        rec.skip("ui.disabled", G_UI, "Kiểm thử giao diện", "Đã tắt bằng QA_BROWSER=0")
        return
    from .. import runtime
    if not runtime.get("qa.browser_enabled"):
        rec.skip("ui.disabled", G_UI, "Kiểm thử giao diện", "Admin đã tắt kiểm thử trình duyệt trong Cấu hình hệ thống")
        return
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        rec.skip("ui.unavailable", G_UI, "Kiểm thử giao diện", "Chưa cài Playwright trong AI service")
        return

    routes = route_map(project_dir)
    files = {p: f for p, f, _ in routes}
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
            try:
                guest = _Session(browser, ctx.base, None)
                cust = _Session(browser, ctx.base, ctx.customer) if ctx.customer else None
                admin = _Session(browser, ctx.base, {**ctx.admin, "user": {"email": ctx.admin["email"], "role": "admin",
                                                                           "name": "Quản trị viên"}}) if ctx.admin else None
                for path, file, need_admin in routes[:25]:
                    label = _LABELS.get(path, path)
                    if ":" in path:
                        if not ctx.product_id or not re.search(r"product|san-pham|sp", path, re.I):
                            rec.skip("ui.page." + path, G_UI, f"Mở trang {label}", "Không suy ra được tham số đường dẫn")
                            continue
                        real = re.sub(r":\w+", str(ctx.product_id), path)
                    else:
                        real = path
                    if need_admin and not admin:
                        rec.skip("ui.page." + path, G_UI, f"Mở trang {label}", "Không có tài khoản quản trị")
                        continue
                    # trang thường mở bằng phiên khách đã đăng nhập (giỏ/thanh toán cần), riêng /login mở khi chưa đăng nhập
                    sess = admin if need_admin else (guest if path == "/login" or not cust else cust)
                    _check_page(rec, sess, real, file, need_admin, label)
                for sess in (guest, cust, admin):
                    if sess:
                        sess.close()

                if ctx.customer:
                    _flow_login(rec, browser, ctx, files.get("/login", "web/src/pages/Login.jsx"))
                    if ctx.product_id:
                        _flow_add_to_cart(rec, browser, ctx, files.get("/products/:id", "web/src/pages/ProductDetail.jsx"))
                        _flow_checkout(rec, browser, ctx, files.get("/checkout", "web/src/pages/Checkout.jsx"))
            finally:
                browser.close()
    except Exception as e:  # noqa: BLE001  (không khởi động được trình duyệt: không chặn run, chỉ báo)
        rec.warn("ui.browser", G_UI, "Kiểm thử giao diện", f"Không chạy được trình duyệt: {type(e).__name__}: {e}")

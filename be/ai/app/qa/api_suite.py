"""Kiểm thử chức năng qua API trên web con ĐANG CHẠY (sau khi build).

Kịch bản cố định (code, không dùng LLM) bám theo chức năng lõi của template ecommerce_basic:
  Tài khoản -> Sản phẩm -> Dữ liệu mẫu theo Spec -> Giỏ hàng & đặt hàng -> Thanh toán -> Quản trị -> Phân quyền
và kiểm thử theo hợp đồng cho API mới trong Plan (api_contract).

Mỗi ca ghi file nghi gây lỗi để Orchestrator đưa đúng file vào vòng sửa.
"""
import datetime as dt
import os
import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

import requests

from ..schemas import Plan, Spec
from .common import (TEST_MARK, Http, Recorder, as_list, body, find_id, find_token, new_test_email, norm,
                     route_missing, short, unwrap)

AUTH, CART, ORDERS, PAY = "api/routes/auth.js", "api/routes/cart.js", "api/routes/orders.js", "api/routes/payments.js"
PROD, CAT, SEED = "api/routes/products.js", "api/routes/categories.js", "db/03_seed.sql"

G_ACC, G_PROD, G_DATA = "Tài khoản", "Sản phẩm", "Dữ liệu mẫu"
G_ORDER, G_ADMIN, G_SEC, G_EXTRA = "Giỏ hàng & đặt hàng", "Quản trị", "Bảo mật & phân quyền", "Tính năng thêm"


@dataclass
class QaContext:
    """Kết quả bộ API dùng lại cho bộ giao diện (tài khoản, id thật)."""
    base: str
    customer: Optional[dict] = None       # {"email", "password", "token", "user"}
    admin: Optional[dict] = None
    product_id: Optional[int] = None
    product_price: int = 0
    category_id: Optional[int] = None
    order_id: Optional[int] = None
    extras: Dict[str, Any] = field(default_factory=dict)


def _register(http: Http, rec: Recorder, tag: str) -> Optional[dict]:
    email, pw = new_test_email(tag), "Qa@123456"
    r = http.post("/api/auth/register", json={"name": f"QA {tag}", "email": email, "password": pw})
    data = body(r)
    tok = find_token(data)
    if r.status_code >= 400 or not tok:
        return None
    user = unwrap(data, keys=("data",))
    user = user.get("user") if isinstance(user, dict) and isinstance(user.get("user"), dict) else {}
    return {"email": email, "password": pw, "token": tok, "user": user}


def _accounts(ctx: QaContext, rec: Recorder) -> None:
    anon = Http(ctx.base)
    cust = _register(anon, rec, "c1")
    rec.check(cust is not None, "acc.register", G_ACC, "Khách đăng ký tài khoản mới",
              "POST /api/auth/register không trả token", AUTH)
    if not cust:
        return
    r = anon.post("/api/auth/login", json={"email": cust["email"], "password": cust["password"]})
    tok = find_token(body(r))
    if rec.check(r.status_code < 400 and bool(tok), "acc.login", G_ACC, "Khách đăng nhập bằng email/mật khẩu",
                 short(r), AUTH):
        cust["token"] = tok
    ctx.customer = cust

    r = anon.post("/api/auth/login", json={"email": cust["email"], "password": "sai-mat-khau"})
    rec.check(r.status_code in (400, 401, 403), "acc.login_wrong", G_SEC, "Từ chối đăng nhập sai mật khẩu",
              f"Mong đợi 401, nhận {short(r)}", AUTH)

    r = Http(ctx.base, cust["token"]).get("/api/auth/me")
    rec.check(r.status_code == 200 and cust["email"] in r.text, "acc.me", G_ACC, "Nhận diện khách đang đăng nhập",
              short(r), AUTH)

    r = anon.post("/api/auth/register", json={"name": "dup", "email": cust["email"], "password": "Qa@123456"})
    rec.check(r.status_code in (400, 409), "acc.dup", G_ACC, "Không cho đăng ký trùng email",
              f"Mong đợi 409, nhận {short(r)}", AUTH, blocking=False)

    email = os.getenv("SMOKE_TEST_EMAIL", "admin@shop.local")
    pw = os.getenv("SMOKE_TEST_PASSWORD", "admin123")
    r = anon.post("/api/auth/login", json={"email": email, "password": pw})
    tok = find_token(body(r))
    if rec.check(r.status_code < 400 and bool(tok), "acc.admin_login", G_ADMIN, "Chủ shop đăng nhập trang quản trị",
                 short(r), AUTH):
        ctx.admin = {"email": email, "password": pw, "token": tok}


def _catalog(ctx: QaContext, rec: Recorder, spec: Optional[Spec]) -> None:
    anon = Http(ctx.base)
    r = anon.get("/api/categories")
    cats = as_list(body(r))
    rec.check(r.status_code == 200, "prod.categories", G_PROD, "Xem danh sách danh mục", short(r), CAT)
    r = anon.get("/api/products")
    prods = [p for p in as_list(body(r)) if isinstance(p, dict) and p.get("id") is not None]
    rec.check(r.status_code == 200 and bool(prods), "prod.list", G_PROD, "Xem danh sách sản phẩm",
              short(r) if r.status_code != 200 else "Danh sách sản phẩm rỗng", PROD if r.status_code != 200 else SEED)
    if not prods:
        return
    real = [p for p in prods if TEST_MARK not in str(p.get("name", ""))] or prods
    p = real[0]
    ctx.product_id = int(p["id"])
    ctx.product_price = int(float(p.get("price") or 0))
    ctx.category_id = next((int(c["id"]) for c in cats if isinstance(c, dict) and c.get("id") is not None), None)

    r = anon.get(f"/api/products/{ctx.product_id}")
    d = unwrap(body(r), keys=("data", "product"))
    rec.check(r.status_code == 200 and isinstance(d, dict) and str(d.get("id")) == str(ctx.product_id),
              "prod.detail", G_PROD, "Xem chi tiết một sản phẩm", short(r), PROD)

    r = anon.get("/api/products/99999999")
    rec.check(r.status_code == 404, "prod.detail_404", G_PROD, "Báo không tìm thấy khi sản phẩm không tồn tại",
              f"Mong đợi 404, nhận {short(r)}", PROD, blocking=False)

    word = next((w for w in str(p.get("name", "")).split() if len(w) >= 3), "")
    if word:
        r = anon.get("/api/products", params={"q": word})
        found = as_list(body(r))
        ok = r.status_code == 200 and found and all(norm(word) in norm(x.get("name", "")) for x in found if isinstance(x, dict))
        rec.check(bool(ok), "prod.search", G_PROD, "Tìm kiếm sản phẩm theo tên",
                  f"q={word}: {short(r)}", PROD)
    if ctx.category_id is not None:
        r = anon.get("/api/products", params={"category": ctx.category_id})
        found = as_list(body(r))
        ok = r.status_code == 200 and all(str(x.get("category_id")) == str(ctx.category_id)
                                          for x in found if isinstance(x, dict) and "category_id" in x)
        rec.check(ok, "prod.filter", G_PROD, "Lọc sản phẩm theo danh mục", short(r), PROD)

    # ---- Dữ liệu mẫu đúng Spec (không chặn nếu chỉ lệch tên; chặn nếu thiếu hẳn)
    if spec:
        cat_names = {norm(c.get("name")) for c in cats if isinstance(c, dict)}
        want = [c for c in spec.categories if c.strip()]
        hit = [c for c in want if norm(c) in cat_names]
        if want:
            if len(hit) == len(want):
                rec.ok("data.categories", G_DATA, "Danh mục đúng như yêu cầu")
            elif len(cat_names) < 2:
                rec.fail("data.categories", G_DATA, "Danh mục đúng như yêu cầu",
                         f"Chỉ có {len(cat_names)} danh mục; yêu cầu: {want}", SEED)
            else:
                rec.warn("data.categories", G_DATA, "Danh mục đúng như yêu cầu",
                         f"Có {len(hit)}/{len(want)} danh mục khớp tên. Thiếu: {[c for c in want if c not in hit]}", SEED)
        prod_names = [norm(x.get("name")) for x in prods]
        want_p = [sp.name for sp in spec.sample_products if sp.name.strip()]
        hit_p = [n for n in want_p if any(norm(n) in pn or pn in norm(n) for pn in prod_names)]
        if want_p:
            if len(hit_p) >= max(1, len(want_p) // 2):
                rec.ok("data.products", G_DATA, "Sản phẩm mẫu đúng như yêu cầu",
                       f"{len(hit_p)}/{len(want_p)} sản phẩm khớp tên")
            elif len(prods) < 3:
                rec.fail("data.products", G_DATA, "Sản phẩm mẫu đúng như yêu cầu",
                         f"Chỉ có {len(prods)} sản phẩm", SEED)
            else:
                rec.warn("data.products", G_DATA, "Sản phẩm mẫu đúng như yêu cầu",
                         f"Chỉ {len(hit_p)}/{len(want_p)} sản phẩm khớp tên", SEED)
        zero = [x.get("name") for x in prods if float(x.get("price") or 0) <= 0]
        rec.check(not zero, "data.prices", G_DATA, "Sản phẩm có giá bán hợp lệ",
                  f"Sản phẩm giá 0: {zero[:5]}", SEED, blocking=False)


def _cart_and_order(ctx: QaContext, rec: Recorder) -> None:
    if not (ctx.customer and ctx.product_id):
        rec.skip("order.flow", G_ORDER, "Giỏ hàng và đặt hàng", "Thiếu tài khoản khách hoặc sản phẩm")
        return
    c = Http(ctx.base, ctx.customer["token"])
    pid = ctx.product_id

    def qty_in_cart() -> Optional[int]:
        items = as_list(body(c.get("/api/cart")))
        for it in items:
            if not isinstance(it, dict):
                continue
            ipid = it.get("product_id") or (it.get("product") or {}).get("id")
            if str(ipid) == str(pid):
                return int(it.get("quantity") or 0)
        return None

    r = c.post("/api/cart", json={"product_id": pid, "quantity": 1})
    rec.check(r.status_code < 400 and qty_in_cart() is not None, "cart.add", G_ORDER, "Thêm sản phẩm vào giỏ hàng",
              short(r), CART)
    r = c.put(f"/api/cart/{pid}", json={"quantity": 2})
    q = qty_in_cart()
    rec.check(r.status_code < 400 and q == 2, "cart.update", G_ORDER, "Đổi số lượng trong giỏ",
              f"{short(r)}; số lượng sau khi đổi = {q}", CART)
    r = c.delete(f"/api/cart/{pid}")
    rec.check(r.status_code < 400 and qty_in_cart() is None, "cart.remove", G_ORDER, "Xóa sản phẩm khỏi giỏ",
              short(r), CART)

    r = c.post("/api/orders", json={"address": "1 Đường Kiểm Thử", "phone": "0900000000", "payment_method": "cod"})
    rec.check(r.status_code in (400, 422), "order.empty_cart", G_ORDER, "Không cho đặt hàng khi giỏ trống",
              f"Mong đợi 400, nhận {short(r)}", ORDERS, blocking=False)
    c.post("/api/cart", json={"product_id": pid, "quantity": 2})
    r = c.post("/api/orders", json={"payment_method": "cod"})
    rec.check(r.status_code in (400, 422), "order.validate", G_ORDER, "Bắt buộc nhập địa chỉ và số điện thoại",
              f"Mong đợi 400 khi thiếu địa chỉ, nhận {short(r)}", ORDERS, blocking=False)

    r = c.post("/api/orders", json={"address": "1 Đường Kiểm Thử, Q1", "phone": "0900000000", "payment_method": "transfer"})
    oid = find_id(body(r))
    if not rec.check(r.status_code < 400 and oid is not None, "order.create", G_ORDER, "Đặt hàng từ giỏ",
                     short(r), ORDERS):
        return
    ctx.order_id = oid
    rec.check(qty_in_cart() is None, "order.cart_cleared", G_ORDER, "Giỏ hàng được làm trống sau khi đặt",
              "Giỏ vẫn còn sản phẩm sau khi đặt hàng", ORDERS)

    r = c.get(f"/api/orders/{oid}")
    o = unwrap(body(r), keys=("data", "order"))
    total = int(float(o.get("total") or 0)) if isinstance(o, dict) else -1
    expect = ctx.product_price * 2
    rec.check(r.status_code == 200 and isinstance(o, dict) and (not expect or total == expect),
              "order.detail", G_ORDER, "Xem lại đơn hàng với đúng tổng tiền",
              f"{short(r)}; tổng={total}, mong đợi={expect}", ORDERS)
    r = c.get("/api/orders")
    rec.check(r.status_code == 200 and any(str(x.get("id")) == str(oid) for x in as_list(body(r)) if isinstance(x, dict)),
              "order.history", G_ORDER, "Khách xem lịch sử đơn hàng của mình", short(r), ORDERS)

    r = c.post(f"/api/payments/order/{oid}/pay")
    p = unwrap(body(c.get(f"/api/payments/order/{oid}")), keys=("data", "payment"))
    rec.check(r.status_code < 400 and isinstance(p, dict) and p.get("status") == "paid",
              "pay.transfer", G_ORDER, "Khách báo đã chuyển khoản", f"{short(r)}; payment={str(p)[:160]}", PAY)

    # Khách khác không xem được đơn của người này
    other = _register(Http(ctx.base), rec, "c2")
    if other:
        r = Http(ctx.base, other["token"]).get(f"/api/orders/{oid}")
        rec.check(r.status_code in (403, 404), "sec.order_isolation", G_SEC, "Khách không xem được đơn của người khác",
                  f"Mong đợi 404, nhận {short(r)}", ORDERS)


def _admin(ctx: QaContext, rec: Recorder) -> None:
    if not ctx.admin:
        rec.skip("admin.flow", G_ADMIN, "Quản lý sản phẩm và đơn hàng", "Không đăng nhập được tài khoản quản trị")
        return
    a = Http(ctx.base, ctx.admin["token"])
    name = f"{TEST_MARK} Sản phẩm kiểm thử"
    r = a.post("/api/products", json={"name": name, "price": 12345, "description": "qa", "stock": 5,
                                      "category_id": ctx.category_id, "image_url": ""})
    new_id = find_id(body(r))
    if rec.check(r.status_code < 400 and new_id is not None, "admin.product_create", G_ADMIN, "Thêm sản phẩm mới",
                 short(r), PROD):
        r = a.put(f"/api/products/{new_id}", json={"name": name + " (sửa)", "price": 23456, "description": "qa",
                                                   "stock": 3, "category_id": ctx.category_id, "image_url": ""})
        d = unwrap(body(a.get(f"/api/products/{new_id}")), keys=("data", "product"))
        rec.check(r.status_code < 400 and isinstance(d, dict) and int(float(d.get("price") or 0)) == 23456,
                  "admin.product_update", G_ADMIN, "Sửa giá sản phẩm", f"{short(r)}; sau khi sửa: {str(d)[:160]}", PROD)
        if ctx.customer:
            r = Http(ctx.base, ctx.customer["token"]).delete(f"/api/products/{new_id}")
            rec.check(r.status_code in (401, 403), "sec.customer_no_admin", G_SEC,
                      "Khách thường không được xóa sản phẩm", f"Mong đợi 403, nhận {short(r)}", PROD)
        r = a.delete(f"/api/products/{new_id}")
        rec.check(r.status_code < 400 and a.get(f"/api/products/{new_id}").status_code == 404,
                  "admin.product_delete", G_ADMIN, "Xóa sản phẩm", short(r), PROD)

    r = a.post("/api/categories", json={"name": f"{TEST_MARK} Danh mục"})
    cid = find_id(body(r))
    if rec.check(r.status_code < 400 and cid is not None, "admin.category", G_ADMIN, "Thêm danh mục", short(r), CAT,
                 blocking=False):
        a.delete(f"/api/categories/{cid}")

    if ctx.order_id:
        r = a.get("/api/orders")
        rec.check(r.status_code == 200 and any(str(x.get("id")) == str(ctx.order_id)
                                               for x in as_list(body(r)) if isinstance(x, dict)),
                  "admin.orders", G_ADMIN, "Chủ shop thấy đơn hàng mới", short(r), ORDERS)
        r = a.put(f"/api/orders/{ctx.order_id}/status", json={"status": "shipping"})
        o = unwrap(body(a.get(f"/api/orders/{ctx.order_id}")), keys=("data", "order"))
        rec.check(r.status_code < 400 and isinstance(o, dict) and o.get("status") == "shipping",
                  "admin.order_status", G_ADMIN, "Cập nhật trạng thái đơn hàng", short(r), ORDERS)
        if ctx.customer:
            r = Http(ctx.base, ctx.customer["token"]).put(f"/api/orders/{ctx.order_id}/status", json={"status": "done"})
            rec.check(r.status_code in (401, 403), "sec.customer_status", G_SEC,
                      "Khách không tự đổi được trạng thái đơn", f"Mong đợi 403, nhận {short(r)}", ORDERS)

    r = Http(ctx.base).get("/api/cart")
    rec.check(r.status_code in (401, 403), "sec.cart_login", G_SEC, "Phải đăng nhập mới xem được giỏ hàng",
              f"Mong đợi 401, nhận {short(r)}", CART)
    r = Http(ctx.base).post("/api/products", json={"name": f"{TEST_MARK} hack", "price": 1})
    rec.check(r.status_code in (401, 403), "sec.anon_product", G_SEC, "Người lạ không thêm được sản phẩm",
              f"Mong đợi 401, nhận {short(r)}", PROD)


# ------------------------------------------------------------------ API mới theo hợp đồng (Plan.api_contract)
def _sample(value: Any, key: str, ctx: QaContext) -> Any:
    """Biến mô tả kiểu dữ liệu của Planner ("int 1-5", "string") thành giá trị mẫu hợp lệ."""
    k = key.lower()
    if isinstance(value, dict):
        return {kk: _sample(vv, kk, ctx) for kk, vv in value.items()}
    if isinstance(value, list):
        return [_sample(value[0], key, ctx)] if value else []
    if isinstance(value, (int, float, bool)) and not isinstance(value, str):
        return value
    v = str(value or "").lower()
    if "product" in k and "id" in k:
        return ctx.product_id or 1
    if "order" in k and "id" in k:
        return ctx.order_id or 1
    if "categor" in k and "id" in k:
        return ctx.category_id or 1
    if any(t in k for t in ("rating", "star", "sao")):
        return 5
    if any(t in v for t in ("int", "number", "số", "float", "decimal")):
        return 1
    if "bool" in v:
        return True
    if "email" in k or "email" in v:
        return "qa@autotest.local"
    if "phone" in k or "điện thoại" in v:
        return "0900000000"
    if "date" in k or "date" in v:
        return dt.date.today().isoformat()
    return f"{TEST_MARK} kiểm thử"


def _parse_request(req: Any) -> Optional[dict]:
    """Planner viết request là dict hoặc chuỗi giả JSON "{product_id: number, rating: number(1-5)}"."""
    if isinstance(req, dict):
        return req
    if isinstance(req, str) and ":" in req:
        fields = re.findall(r"[\"']?(\w+)[\"']?\s*:\s*([^,}]+(?:\([^)]*\))?)", req)
        return {k: v.strip() for k, v in fields} or None
    return None


def _fill_path(path: str, ctx: QaContext) -> str:
    def rep(m):
        name = m.group(1).lower()
        if "order" in name:
            return str(ctx.order_id or 1)
        if "categor" in name:
            return str(ctx.category_id or 1)
        if "user" in name and ctx.customer:
            return str((ctx.customer.get("user") or {}).get("id") or 1)
        if "code" in name or "slug" in name:
            return "AUTOTEST"
        return str(ctx.product_id or 1)
    return re.sub(r":(\w+)", rep, path)


def _contract(ctx: QaContext, rec: Recorder, plan: Optional[Plan]) -> None:
    eps = list(plan.api_contract) if plan else []
    if not eps:
        return
    tokens = {"anon": None, "customer": (ctx.customer or {}).get("token"), "admin": (ctx.admin or {}).get("token")}
    for i, ep in enumerate(eps[:20]):
        method = ep.method.upper()
        seg = ep.path.strip("/").split("/")[0]
        file = f"api/routes/custom/{seg}.js"
        url = "/api" + _fill_path(ep.path, ctx)
        label = f"{method} {ep.path}"
        purpose = ep.purpose or label
        auth = (ep.auth or "public").lower()
        req = _parse_request(ep.request)
        payload = _sample(req, "body", ctx) if req and method != "GET" else None
        tid = f"extra.{i}"

        # 1) Phân quyền: API user/admin phải từ chối người lạ
        if auth in ("user", "admin"):
            r = Http(ctx.base).call(method, url, json=payload)
            if route_missing(r):
                rec.fail(tid + ".route", G_EXTRA, f"{purpose}", f"{label}: chưa có route ({short(r)})", file)
                continue
            rec.check(r.status_code in (401, 403), tid + ".auth", G_SEC, f"Phải đăng nhập: {purpose}",
                      f"{label} không cần đăng nhập vẫn trả {short(r)}", file, blocking=method != "GET")
        if auth == "admin" and tokens["customer"]:
            r = Http(ctx.base, tokens["customer"]).call(method, url, json=payload)
            rec.check(r.status_code in (401, 403), tid + ".role", G_SEC, f"Chỉ chủ shop: {purpose}",
                      f"Khách thường gọi {label} nhận {short(r)}", file, blocking=method != "GET")

        # 2) Chức năng: gọi đúng quyền. Không gọi PUT/DELETE (tránh phá dữ liệu thật của shop)
        if method in ("PUT", "PATCH", "DELETE"):
            rec.skip(tid + ".call", G_EXTRA, purpose, "Không chạy thao tác sửa/xóa trên dữ liệu thật; chỉ kiểm tra phân quyền")
            continue
        if method == "POST" and auth == "admin":
            rec.skip(tid + ".call", G_EXTRA, purpose, "Không tạo dữ liệu quản trị giả; chỉ kiểm tra phân quyền")
            continue
        who = "admin" if auth == "admin" else ("customer" if auth == "user" else ("customer" if method == "POST" else "anon"))
        if who != "anon" and not tokens[who]:
            rec.skip(tid + ".call", G_EXTRA, purpose, "Thiếu tài khoản để gọi")
            continue
        r = Http(ctx.base, tokens[who]).call(method, url, json=payload)
        if route_missing(r):
            rec.fail(tid + ".call", G_EXTRA, purpose, f"{label}: chưa có route ({short(r)})", file)
        elif r.status_code >= 500:
            rec.fail(tid + ".call", G_EXTRA, purpose, f"{label} lỗi máy chủ: {short(r)} | body={str(payload)[:200]}", file)
        elif method == "GET" and r.status_code == 200 and body(r) is None:
            rec.fail(tid + ".call", G_EXTRA, purpose, f"{label} không trả JSON: {r.text[:160]}", file)
        elif r.status_code >= 400:
            rec.warn(tid + ".call", G_EXTRA, purpose,
                     f"{label} trả {short(r)} với dữ liệu mẫu {str(payload)[:200]} (có thể do dữ liệu mẫu chưa hợp lệ)", file)
        else:
            rec.ok(tid + ".call", G_EXTRA, purpose, f"{label} -> HTTP {r.status_code}")


def run_api_suite(base: str, spec: Optional[Spec], plan: Optional[Plan], rec: Recorder) -> QaContext:
    ctx = QaContext(base=base)
    for step in (lambda: _accounts(ctx, rec), lambda: _catalog(ctx, rec, spec),
                 lambda: _cart_and_order(ctx, rec), lambda: _admin(ctx, rec), lambda: _contract(ctx, rec, plan)):
        try:
            step()
        except requests.RequestException as e:   # web con không phản hồi giữa chừng
            rec.fail("api.network", "Hệ thống", "Kết nối tới website", f"{type(e).__name__}: {e}", "(hạ tầng)")
        except Exception as e:  # noqa: BLE001  (lỗi của chính bộ test: ghi cảnh báo, không chặn run)
            rec.warn("api.internal", "Hệ thống", "Bộ kiểm thử API", f"{type(e).__name__}: {e}")
    return ctx

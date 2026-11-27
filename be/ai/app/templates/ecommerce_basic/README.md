# Template bán hàng `ecommerce_basic`

Website thương mại điện tử đầy đủ chức năng cơ bản: **React + Vite** (giao diện), **Node.js + Express** (API), **PostgreSQL** (cơ sở dữ liệu), đóng gói bằng **Docker Compose**.

## 1. Chức năng

**Khách hàng**
- Đăng ký, đăng nhập (JWT), cập nhật hồ sơ, đổi mật khẩu (API)
- Trang chủ: sản phẩm nổi bật, mới nhất, danh mục
- Danh sách sản phẩm: tìm kiếm, lọc theo danh mục và khoảng giá, sắp xếp, phân trang
- Chi tiết sản phẩm: giá khuyến mãi, tồn kho, đánh giá 1–5 sao
- Giỏ hàng: khách chưa đăng nhập lưu ở trình duyệt, đăng nhập xong tự gộp vào giỏ của tài khoản
- Thanh toán: thông tin giao hàng, mã giảm giá, phí vận chuyển (miễn phí từ 500.000đ), 3 phương thức: COD, chuyển khoản, thẻ (mô phỏng)
- Đơn hàng của tôi: theo dõi trạng thái, hủy đơn khi còn "Chờ xác nhận"

**Quản trị (role `admin`)**
- Tổng quan: doanh thu, số đơn, khách hàng, biểu đồ 7 ngày, sản phẩm bán chạy, cảnh báo sắp hết hàng
- Quản lý sản phẩm (thêm/sửa/xóa, ẩn/hiện, nổi bật, giá khuyến mãi, tồn kho) và danh mục
- Quản lý đơn hàng: lọc theo trạng thái, đổi trạng thái, xác nhận đã nhận tiền chuyển khoản

**Quy tắc nghiệp vụ**
- Đặt hàng chạy trong một transaction: khóa tồn kho, kiểm tra đủ hàng, trừ kho, xóa giỏ.
- Hủy đơn (khách hoặc admin) tự hoàn lại tồn kho; thanh toán chuyển thành `refunded` hoặc `failed`.
- Đơn COD tự chuyển "đã thanh toán" khi admin đặt trạng thái "Đã giao".
- Đơn lưu tên và giá sản phẩm tại thời điểm mua, nên sửa giá sau đó không ảnh hưởng đơn cũ.

## 2. Cấu trúc thư mục

```
ecommerce_basic/
├── README.md                  # Tài liệu này
├── manifest.yaml              # Mô tả template: stack, tính năng, biến môi trường, điểm mở rộng
├── skill_bindings.yaml        # Gắn skill của trình sinh mã với từng thư mục
└── files/
    ├── docker-compose.yml     # Chạy db + api + web cùng lúc
    ├── .env.example           # Mẫu biến môi trường (copy thành .env)
    ├── api/                   # Backend Express (cổng 4000)
    │   ├── Dockerfile
    │   ├── package.json
    │   ├── server.js          # Chờ DB sẵn sàng rồi mở cổng
    │   ├── app.js             # Khai báo middleware, mount route, nạp route custom
    │   ├── db.js              # Kết nối PostgreSQL, helper tx(), đổi snake_case -> camelCase
    │   ├── middlewares/
    │   │   ├── auth.js        # Xác thực JWT (auth, optionalAuth, signToken)
    │   │   ├── role.js        # Phân quyền requireRole('admin')
    │   │   └── errorHandler.js# HttpError, asyncHandler, xử lý lỗi chung
    │   └── routes/
    │       ├── auth.js        # /api/auth       đăng ký, đăng nhập, hồ sơ, đổi mật khẩu
    │       ├── categories.js  # /api/categories danh mục (CRUD cho admin)
    │       ├── products.js    # /api/products   danh sách, chi tiết, đánh giá, CRUD cho admin
    │       ├── cart.js        # /api/cart       giỏ hàng của tài khoản
    │       ├── orders.js      # /api/orders     đặt hàng, đơn của tôi, thống kê, quản lý đơn
    │       ├── payments.js    # /api/payments   thanh toán thẻ (mô phỏng), xác nhận tiền
    │       └── custom/        # Route tự thêm: <tên>.js  ->  /api/custom/<tên>
    ├── db/                    # PostgreSQL (chạy file .sql theo thứ tự lần khởi tạo đầu tiên)
    │   ├── Dockerfile
    │   ├── 01_init.sql        # Bảng: users, categories, products, cart_items, coupons, orders, order_items, payments
    │   ├── 02_extra.sql       # Bảng reviews, index, trigger updated_at
    │   └── 03_seed.sql        # Dữ liệu mẫu: tài khoản, danh mục, 12 sản phẩm, mã giảm giá
    └── web/                   # Frontend React (cổng 3000)
        ├── Dockerfile         # Build Vite rồi phục vụ bằng Nginx
        ├── nginx.conf         # Chuyển /api sang container api, SPA fallback
        ├── vite.config.js     # Dev server + proxy /api
        ├── package.json
        ├── index.html
        └── src/
            ├── main.jsx, App.jsx        # Khởi tạo và định tuyến (có bảo vệ trang theo đăng nhập/role)
            ├── api/client.js            # fetch có gắn token, định dạng tiền, nhãn trạng thái
            ├── context/                 # AuthContext, CartContext
            ├── components/              # Header, Footer, ProductCard
            ├── pages/
            │   ├── Home.jsx, ProductList.jsx, ProductDetail.jsx
            │   ├── Cart.jsx, Checkout.jsx, Orders.jsx, Login.jsx
            │   └── admin/               # Dashboard.jsx, ProductManage.jsx, OrderManage.jsx
            ├── theme/                   # theme.css (biến màu, font) + tokens.json
            └── custom/                  # Nơi đặt code tùy biến thêm
```

## 3. Yêu cầu

- Docker và Docker Compose v2 (cách khuyên dùng), hoặc Node.js 20+ và PostgreSQL 16+ nếu chạy thủ công.

## 4. Chạy bằng Docker (khuyên dùng)

```bash
cd files
cp .env.example .env        # đổi JWT_SECRET và POSTGRES_PASSWORD
docker compose up --build
```

Sau khi build xong:

| Dịch vụ | Địa chỉ |
|---|---|
| Website | http://localhost:3000 |
| API | http://localhost:4000/api/health |
| PostgreSQL | localhost:5432 (user/pass theo `.env`) |

Tài khoản mẫu:

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Admin | `admin@shop.local` | `Admin@123` |
| Khách hàng | `customer@shop.local` | `Customer@123` |

Mã giảm giá mẫu: `WELCOME10` (giảm 10%, đơn từ 200.000đ), `GIAM50K` (giảm 50.000đ, đơn từ 500.000đ). Thẻ thử nghiệm: `4242 4242 4242 4242` (thành công), `4000 0000 0000 0002` (bị từ chối).

Các lệnh hữu ích:

```bash
docker compose down            # dừng
docker compose down -v         # dừng và xóa dữ liệu DB (các file .sql sẽ chạy lại lần sau)
docker compose logs -f api     # xem log API
```

> File `.sql` chỉ chạy khi volume DB còn trống. Muốn áp dụng thay đổi SQL, chạy `docker compose down -v` rồi `up --build`.

## 5. Chạy thủ công khi phát triển

```bash
# 1) Database: tạo DB rồi chạy lần lượt 3 file SQL
createdb shop
psql -d shop -f files/db/01_init.sql -f files/db/02_extra.sql -f files/db/03_seed.sql

# 2) API
cd files/api
npm install
export DATABASE_URL=postgres://USER:PASS@localhost:5432/shop
export JWT_SECRET=dev-secret
npm run dev                     # http://localhost:4000

# 3) Web (terminal khác)
cd files/web
npm install
npm run dev                     # http://localhost:3000, tự proxy /api -> localhost:4000
```

## 6. Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `DATABASE_URL` | `postgres://shop:shop_pass@localhost:5432/shop` | Chuỗi kết nối DB (API) |
| `JWT_SECRET` | `dev-secret-change-me` | Khóa ký token. **Bắt buộc đổi khi chạy thật** |
| `JWT_EXPIRES_IN` | `7d` | Thời hạn đăng nhập |
| `SHIPPING_FEE` | `30000` | Phí vận chuyển (đ) |
| `FREE_SHIP_THRESHOLD` | `500000` | Đơn từ mức này được miễn phí vận chuyển |
| `BANK_INFO` | Vietcombank - ... | Thông tin chuyển khoản hiển thị ở trang thanh toán |
| `CORS_ORIGIN` | cho phép tất cả | Danh sách origin, cách nhau bằng dấu phẩy |

## 7. API chính

| Method | Đường dẫn | Quyền | Mô tả |
|---|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | công khai | Đăng ký, đăng nhập |
| GET/PUT | `/api/auth/me` | đăng nhập | Xem/sửa hồ sơ |
| PUT | `/api/auth/password` | đăng nhập | Đổi mật khẩu |
| GET | `/api/categories` | công khai | Danh sách danh mục |
| GET | `/api/products?q=&category=&minPrice=&maxPrice=&sort=&page=&limit=&featured=1` | công khai | Danh sách sản phẩm |
| GET | `/api/products/:idHoặcSlug` | công khai | Chi tiết sản phẩm |
| GET/POST | `/api/products/:id/reviews` | công khai / đăng nhập | Xem, gửi đánh giá |
| POST/PUT/DELETE | `/api/products`, `/api/categories` | admin | Thêm, sửa, xóa |
| GET/DELETE | `/api/cart` | đăng nhập | Xem, xóa giỏ |
| POST | `/api/cart/items`, `/api/cart/merge` | đăng nhập | Thêm sản phẩm, gộp giỏ khách |
| PUT/DELETE | `/api/cart/items/:productId` | đăng nhập | Đổi số lượng, xóa |
| GET | `/api/orders/config` | công khai | Phí ship, phương thức thanh toán |
| POST | `/api/orders/coupon/validate` | đăng nhập | Kiểm tra mã giảm giá |
| POST | `/api/orders` | đăng nhập | Đặt hàng từ giỏ |
| GET | `/api/orders/my`, `/api/orders/:id` | đăng nhập | Đơn hàng của tôi |
| POST | `/api/orders/:id/cancel` | đăng nhập | Hủy đơn đang chờ xác nhận |
| POST | `/api/payments/:orderId/pay` | đăng nhập | Thanh toán thẻ (mô phỏng) |
| GET | `/api/orders/admin/all`, `/api/orders/admin/stats` | admin | Danh sách đơn, thống kê |
| PUT | `/api/orders/admin/:id/status` | admin | Đổi trạng thái đơn |
| PUT | `/api/payments/:orderId/status` | admin | Đổi trạng thái thanh toán |

Trạng thái đơn: `pending` → `confirmed` → `shipping` → `delivered`, hoặc `cancelled`.

## 8. Tùy biến

- **Giao diện:** sửa biến màu/font ở `web/src/theme/theme.css` (và `tokens.json` để đồng bộ). Đổi tên cửa hàng ở `components/Header.jsx`, `Footer.jsx`, `index.html`.
- **Thêm API:** tạo `api/routes/custom/ten.js` export một `express.Router()`, API tự mount tại `/api/custom/ten`.
- **Thêm trang:** đặt component vào `web/src/custom/` rồi thêm `<Route>` trong `App.jsx`.
- **Thêm bảng/cột:** tạo `04_*.sql` trong `db/` và thêm vào dòng `COPY` của `db/Dockerfile`.

## 9. Trước khi đưa lên môi trường thật

- Đổi `JWT_SECRET`, `POSTGRES_PASSWORD`; bỏ `03_seed.sql` (tài khoản mẫu dùng mật khẩu công khai) khỏi `db/Dockerfile`.
- Thanh toán thẻ trong `routes/payments.js` chỉ là **mô phỏng**; hãy tích hợp cổng thật (VNPay, MoMo, Stripe...) và xác minh giao dịch phía server.
- Ảnh sản phẩm hiện nhập bằng đường dẫn URL (dữ liệu mẫu dùng ảnh minh họa từ picsum.photos); nếu cần tải ảnh lên, thêm dịch vụ lưu trữ như S3.
- Bật HTTPS (reverse proxy hoặc dịch vụ cloud), giới hạn `CORS_ORIGIN`, thêm rate limit cho `/api/auth`.
- Chưa có: gửi email xác nhận, quên mật khẩu, địa chỉ giao hàng nhiều bản ghi, đa ảnh/biến thể sản phẩm.

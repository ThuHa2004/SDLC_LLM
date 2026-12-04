# Đưa AI Web Studio lên Internet bằng Cloudflare Tunnel

Sau khi làm xong, hệ thống có 2 loại địa chỉ:

| Thành phần | Địa chỉ công khai | Trỏ vào máy chủ |
|---|---|---|
| Studio (giao diện + API) | `https://studio.tenmien.com` | `http://localhost:8080` |
| Web xem trước do AI tạo | `https://p7000.tenmien.com` … `https://p7100.tenmien.com` | `http://localhost:7000` … `7100` |

**Cloudflare Tunnel** là một chương trình (`cloudflared`) chạy trên máy Ubuntu, chủ động kết nối ra Cloudflare:

- **Không cần mở cổng router** hay có IP tĩnh.
- Cloudflare tự cấp **HTTPS**.
- Chỉ những địa chỉ khai trong file cấu hình mới ra được Internet. phpMyAdmin (8081), data-service (5000) và MySQL vẫn nằm trong máy.

> Thay `tenmien.com` bằng tên miền thật của bạn trong toàn bộ hướng dẫn.

---

## Bước 0. Chuẩn bị

1. **Một tên miền đã đưa vào Cloudflare** (gói Free là đủ). Có hai cách:
   - Mua tên miền ở nhà cung cấp bất kỳ, rồi trên Cloudflare chọn *Add a site* và đổi **nameserver** ở nơi mua sang 2 nameserver Cloudflare đưa cho bạn.
   - Hoặc mua trực tiếp trong Cloudflare (*Domain Registration*).

   Chờ trạng thái tên miền chuyển sang **Active**.
2. Máy Ubuntu đang chạy hệ thống (`docker compose ps` thấy đủ dịch vụ) và có Internet.

> Muốn thử nhanh khi chưa có tên miền thì chạy `cloudflared tunnel --url http://localhost:8080` để nhận một địa chỉ `https://xxxx.trycloudflare.com` tạm thời. Cách này **chỉ mở được Studio**, web xem trước không xem được, và địa chỉ đổi mỗi lần chạy. Chỉ dùng để thử.

---

## Bước 1. Bảo mật trước khi mở ra Internet (bắt buộc)

Khi lên Internet, ai cũng truy cập được trang đăng nhập. Hãy làm đủ các mục sau.

### 1.1 Đổi email và mật khẩu admin Studio
Mật khẩu mặc định `admin123` phải đổi. Trong thư mục `~/chatbot`, chạy cả khối lệnh dưới đây. Lệnh sẽ **hỏi** email cũ, email mới và mật khẩu mới. Mật khẩu gõ vào không hiện lên màn hình và không bị lưu vào lịch sử lệnh.

```bash
read -p  "Email admin HIỆN TẠI (Enter = admin@studio.local): " OLD_EMAIL; OLD_EMAIL=${OLD_EMAIL:-admin@studio.local}
read -p  "Email admin MỚI (Enter = giữ nguyên): " NEW_EMAIL; NEW_EMAIL=${NEW_EMAIL:-$OLD_EMAIL}
read -s -p "Mật khẩu MỚI (ít nhất 10 ký tự): " NEW_PASS; echo
docker compose exec -T -e OLD_EMAIL="$OLD_EMAIL" -e NEW_EMAIL="$NEW_EMAIL" -e NEW_PASS="$NEW_PASS" data-service node -e "
const b=require('bcryptjs'),p=require('./db'),e=process.env;
(async()=>{
  if ((e.NEW_PASS||'').length < 10) { console.log('Mật khẩu quá ngắn, chưa đổi gì.'); process.exit(1); }
  const [r]=await p.query('UPDATE users SET email=?, password_hash=? WHERE email=?',
    [e.NEW_EMAIL.trim().toLowerCase(), await b.hash(e.NEW_PASS,10), e.OLD_EMAIL.trim()]);
  console.log(r.affectedRows ? 'Đã đổi xong. Đăng nhập bằng: '+e.NEW_EMAIL : 'Không tìm thấy tài khoản '+e.OLD_EMAIL);
  process.exit();
})().catch(x=>{console.log('Lỗi:', x.code==='ER_DUP_ENTRY'?'email mới đã có người dùng':x.message);process.exit(1)})"
unset NEW_PASS
```

**Nếu đổi email**, phải sửa thêm trong file `.env` cho khớp:
```
ADMIN_EMAIL=email-moi-cua-ban@...
ADMIN_PASS=mat-khau-moi-cua-ban
```
Mỗi lần khởi động, hệ thống tìm tài khoản có email `ADMIN_EMAIL`. Không thấy thì nó **tự tạo lại admin mặc định** với `ADMIN_PASS` (mặc định `admin123`). Nếu không sửa `.env`, lần khởi động sau sẽ lại xuất hiện tài khoản `admin@studio.local / admin123`.

### 1.2 Khóa bí mật trong `.env` phải là chuỗi ngẫu nhiên
Mở `.env` và kiểm tra `JWT_SECRET` và `INTERNAL_TOKEN`. Nếu còn là giá trị mẫu thì tạo chuỗi mới bằng lệnh:

```bash
openssl rand -hex 32
```

Sau khi đổi, chạy `docker compose up -d`.

- Đổi `JWT_SECRET` khiến mọi người phải đăng nhập lại.
- Đổi `INTERNAL_TOKEN` thì phải nhập lại API key trong *Cấu hình hệ thống*, vì key đã lưu được mã hóa bằng khóa này.

### 1.3 Giới hạn sử dụng (tránh tốn tiền API DeepSeek)
Vào **Admin → Cấu hình hệ thống** và đặt:
- **Số lần tạo/sửa web mỗi người mỗi ngày:** ví dụ `5`.
- **Số web chạy cùng lúc tối đa:** ví dụ `10`, tùy RAM máy (mỗi web con cần khoảng 300–500 MB).
- **Cho phép tự đăng ký:** tắt nếu chỉ muốn tự cấp tài khoản.

### 1.4 Không đưa ra Internet
Không đưa phpMyAdmin (8081), data-service (5000) hay MySQL vào tunnel. File cấu hình ở bước 4 đã chỉ khai Studio và các web xem trước.

---

## Bước 2. Cài `cloudflared` trên máy Ubuntu

```bash
curl -L -o /tmp/cloudflared.deb \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i /tmp/cloudflared.deb
cloudflared --version
```

(Máy ARM thì đổi `amd64` thành `arm64`.)

---

## Bước 3. Đăng nhập và tạo tunnel

```bash
cloudflared tunnel login
```

Lệnh này in ra một đường link. Mở link bằng trình duyệt, đăng nhập Cloudflare và **chọn tên miền** của bạn. File `~/.cloudflared/cert.pem` sẽ được tạo.

```bash
cloudflared tunnel create ai-studio
```

Lệnh này in ra **Tunnel ID**, dạng `6f1c...-....-....`, và tạo file `~/.cloudflared/<TUNNEL_ID>.json`. Hãy ghi lại Tunnel ID.

---

## Bước 4. Tạo file cấu hình

Đoạn lệnh dưới đây sinh tự động **101 quy tắc** cho các cổng 7000–7100. Sửa 3 biến ở đầu cho đúng với máy của bạn rồi chạy:

```bash
DOMAIN=tenmien.com
TUNNEL_ID=dan-tunnel-id-vao-day
PMIN=7000; PMAX=7100          # khớp với "Dải cổng" trong Cấu hình hệ thống

sudo mkdir -p /etc/cloudflared
sudo cp ~/.cloudflared/$TUNNEL_ID.json /etc/cloudflared/
{
  echo "tunnel: $TUNNEL_ID"
  echo "credentials-file: /etc/cloudflared/$TUNNEL_ID.json"
  echo "ingress:"
  echo "  - hostname: studio.$DOMAIN"
  echo "    service: http://localhost:8080"
  for p in $(seq $PMIN $PMAX); do
    echo "  - hostname: p$p.$DOMAIN"
    echo "    service: http://localhost:$p"
  done
  echo "  - service: http_status:404"
} | sudo tee /etc/cloudflared/config.yml > /dev/null

cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate
```

Kết quả phải in ra `OK`.

---

## Bước 5. Trỏ tên miền vào tunnel

```bash
cloudflared tunnel route dns ai-studio studio.tenmien.com
cloudflared tunnel route dns ai-studio '*.tenmien.com'
```

- Bản ghi thứ hai là **ký tự đại diện**: mọi địa chỉ `pXXXX.tenmien.com` đều đi vào tunnel. Chứng chỉ HTTPS miễn phí của Cloudflare đã bao phủ dạng `*.tenmien.com`.
- Nếu lệnh thứ hai báo lỗi, vào **Cloudflare Dashboard → DNS → Add record** và tạo bản ghi:
  - Type: `CNAME`
  - Name: `*`
  - Target: `<TUNNEL_ID>.cfargotunnel.com`
  - Proxy: **bật (đám mây cam)**
- Các bản ghi riêng sẵn có như `www` hay `@` vẫn ưu tiên hơn bản ghi `*`, nên website khác trên cùng tên miền (nếu có) không bị ảnh hưởng.

---

## Bước 6. Chạy tunnel như một dịch vụ (tự bật lại khi khởi động máy)

```bash
sudo cloudflared service install
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared --no-pager
```

Trạng thái phải là `active (running)`. Xem log bằng lệnh `sudo journalctl -u cloudflared -f`.

---

## Bước 7. Khai địa chỉ công khai trong Studio

1. Mở `https://studio.tenmien.com` và đăng nhập admin.
2. Vào **Cấu hình hệ thống → Web xem trước → Địa chỉ công khai web xem trước** và nhập:
   ```
   https://p{port}.tenmien.com
   ```
3. Lưu, rồi **tải lại trang** (Ctrl+F5).

Từ đây khung xem trước, nút "Mở website" trong Lịch sử và ở các trang khác đều dùng `https://p7005.tenmien.com` thay cho `http://IP:7005`. Để trống ô này thì hệ thống quay về cách cũ, dùng trong mạng LAN.

---

## Bước 8. Kiểm tra

Dùng điện thoại tắt Wi-Fi (dùng 4G) để chắc chắn đang đi qua Internet:

1. `https://studio.tenmien.com`: đăng ký hoặc đăng nhập được.
2. Tạo một website. Khi xong, khung xem trước hiện web và nút "Mở website" mở được `https://p70xx.tenmien.com`.
3. Tải gói mã nguồn & hướng dẫn (ZIP) được.
4. `https://p7999.tenmien.com` (cổng không khai) phải trả lỗi 404, nghĩa là tunnel không lộ cổng lạ.

---

## Bước 9 (tùy chọn). Đăng nhập Google

Trong Google Cloud Console → Client ID, thêm **Authorized JavaScript origins**: `https://studio.tenmien.com`. Sau đó bật tính năng trong *Cấu hình hệ thống → Đăng nhập bằng Google*. Bây giờ địa chỉ đã là HTTPS nên Google chấp nhận.

---

## Lưu ý vận hành

- **Đổi dải cổng** trong Cấu hình hệ thống thì phải chạy lại đoạn lệnh ở bước 4 với `PMIN`/`PMAX` mới, rồi chạy `sudo systemctl restart cloudflared`.
- **Web xem trước là công khai:** ai biết địa chỉ `pXXXX` đều xem được. Trang quản trị của web con dùng tài khoản demo `admin@shop.local / admin123`, nên người lạ có thể vào xem và thử. Đây chỉ là bản demo. Dữ liệu thật hãy cài từ gói ZIP, vì gói ZIP tự sinh mật khẩu riêng. Nếu muốn chỉ người được mời mới xem được, dùng **Cloudflare Zero Trust → Access → Applications** để bảo vệ `*.tenmien.com` bằng email OTP. Lưu ý không áp cho `studio.` nếu muốn mọi người tự đăng ký.
- **Giới hạn 100 giây của Cloudflare:** mỗi lần gọi API phải trả lời trong 100 giây, nếu không sẽ gặp lỗi 524. Việc tạo và sửa web chạy nền nên không bị ảnh hưởng; chỉ khi DeepSeek trả lời một tin nhắn chat quá chậm mới có thể gặp lỗi này.
- **Máy chủ phải luôn bật.** Tunnel chỉ là đường ống: tắt máy Ubuntu thì cả Studio lẫn web xem trước đều không truy cập được.
- **Gỡ tunnel:** `sudo systemctl disable --now cloudflared`, rồi `cloudflared tunnel delete ai-studio` và xóa các bản ghi DNS trên Cloudflare.

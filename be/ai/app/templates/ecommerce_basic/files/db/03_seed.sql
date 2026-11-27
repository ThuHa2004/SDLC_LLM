-- 03_seed.sql : dữ liệu mẫu (bỏ file này khỏi Dockerfile khi chạy thật)
-- Tài khoản: admin@shop.local / Admin@123  |  customer@shop.local / Customer@123
INSERT INTO users (email, password_hash, full_name, phone, address, role) VALUES
 ('admin@shop.local',    crypt('Admin@123',    gen_salt('bf', 10)), 'Quản trị viên', '0900000001', '1 Lê Lợi, Quận 1, TP.HCM', 'admin'),
 ('customer@shop.local', crypt('Customer@123', gen_salt('bf', 10)), 'Nguyễn Văn An', '0900000002', '25 Trần Phú, Hải Châu, Đà Nẵng', 'customer');

INSERT INTO categories (name, slug, description) VALUES
 ('Thời trang',         'thoi-trang', 'Quần áo, giày dép, phụ kiện'),
 ('Điện tử',            'dien-tu',    'Tai nghe, sạc, phụ kiện công nghệ'),
 ('Nhà cửa & đời sống', 'nha-cua',    'Đồ dùng gia đình, trang trí'),
 ('Sách',               'sach',       'Sách kỹ năng, văn học'),
 ('Thể thao',           'the-thao',   'Dụng cụ và trang phục thể thao');

INSERT INTO products (category_id, name, slug, description, price, sale_price, stock, image_url, is_featured) VALUES
 (1,'Áo thun cotton basic','ao-thun-cotton-basic','Áo thun 100% cotton, form rộng thoải mái, thấm hút mồ hôi tốt.',189000,149000,120,'https://picsum.photos/seed/aothun/600/600',TRUE),
 (1,'Quần jean ống đứng','quan-jean-ong-dung','Quần jean co giãn nhẹ, màu xanh đậm, phù hợp đi làm và đi chơi.',459000,NULL,60,'https://picsum.photos/seed/quanjean/600/600',FALSE),
 (1,'Giày sneaker trắng','giay-sneaker-trang','Giày sneaker da tổng hợp, đế cao su êm, dễ phối đồ.',690000,590000,35,'https://picsum.photos/seed/sneaker/600/600',TRUE),
 (2,'Tai nghe Bluetooth không dây','tai-nghe-bluetooth','Pin 30 giờ, chống ồn chủ động, kết nối đa điểm.',1290000,990000,45,'https://picsum.photos/seed/taighe/600/600',TRUE),
 (2,'Sạc dự phòng 20.000mAh','sac-du-phong-20000','Sạc nhanh 22.5W, hai cổng USB và một cổng Type-C.',520000,NULL,80,'https://picsum.photos/seed/sacdp/600/600',FALSE),
 (2,'Chuột không dây yên tĩnh','chuot-khong-day','Chuột văn phòng, nút bấm êm, pin dùng 12 tháng.',249000,199000,3,'https://picsum.photos/seed/chuot/600/600',FALSE),
 (3,'Bình giữ nhiệt 500ml','binh-giu-nhiet-500ml','Inox 304, giữ nóng 12 giờ, giữ lạnh 24 giờ.',299000,NULL,90,'https://picsum.photos/seed/binhnuoc/600/600',TRUE),
 (3,'Đèn bàn LED chống cận','den-ban-led','3 chế độ ánh sáng, điều chỉnh độ sáng, cổng sạc USB.',380000,329000,40,'https://picsum.photos/seed/denban/600/600',FALSE),
 (4,'Sách Tư duy nhanh và chậm','tu-duy-nhanh-va-cham','Cuốn sách kinh điển về cách con người ra quyết định.',189000,NULL,70,'https://picsum.photos/seed/sach1/600/600',FALSE),
 (4,'Sách Thói quen nguyên tử','thoi-quen-nguyen-tu','Phương pháp xây dựng thói quen tốt từng bước nhỏ.',169000,139000,100,'https://picsum.photos/seed/sach2/600/600',TRUE),
 (5,'Thảm tập yoga chống trượt','tham-yoga','Dày 6mm, chống trượt hai mặt, kèm túi đựng.',259000,NULL,55,'https://picsum.photos/seed/yoga/600/600',FALSE),
 (5,'Bộ dây kháng lực 5 mức','day-khang-luc','Bộ 5 dây tập gym tại nhà, kèm hướng dẫn bài tập.',199000,159000,0,'https://picsum.photos/seed/daykl/600/600',FALSE);

INSERT INTO coupons (code, discount_type, discount_value, min_order, max_uses) VALUES
 ('WELCOME10','percent',10,200000,NULL),
 ('GIAM50K','fixed',50000,500000,100);

INSERT INTO reviews (product_id, user_id, rating, comment) VALUES
 (1,2,5,'Vải mềm, mặc rất thoải mái.'),
 (4,2,4,'Âm thanh tốt, pin trâu. Đệm tai hơi chặt lúc đầu.');

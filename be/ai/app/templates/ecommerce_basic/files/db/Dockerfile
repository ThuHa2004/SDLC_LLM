FROM postgres:16-alpine
# Mọi file .sql được chạy theo thứ tự tên file khi khởi tạo DB lần đầu
COPY 01_init.sql 02_extra.sql 03_seed.sql /docker-entrypoint-initdb.d/

-- 01_init.sql : bảng chính của cửa hàng
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT         NOT NULL,
  full_name     VARCHAR(150) NOT NULL,
  phone         VARCHAR(30),
  address       TEXT,
  role          VARCHAR(20)  NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE categories (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  slug        VARCHAR(160) NOT NULL UNIQUE,
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id          SERIAL PRIMARY KEY,
  category_id INT REFERENCES categories(id) ON DELETE SET NULL,
  name        VARCHAR(255) NOT NULL,
  slug        VARCHAR(300) NOT NULL UNIQUE,
  description TEXT,
  price       NUMERIC(12,0) NOT NULL CHECK (price >= 0),
  sale_price  NUMERIC(12,0) CHECK (sale_price IS NULL OR sale_price >= 0),
  stock       INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
  image_url   TEXT,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE cart_items (
  user_id    INT NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
  product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity   INT NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE coupons (
  id             SERIAL PRIMARY KEY,
  code           VARCHAR(50) NOT NULL UNIQUE,
  discount_type  VARCHAR(10) NOT NULL CHECK (discount_type IN ('percent','fixed')),
  discount_value NUMERIC(12,0) NOT NULL CHECK (discount_value > 0),
  min_order      NUMERIC(12,0) NOT NULL DEFAULT 0,
  max_uses       INT,
  used_count     INT NOT NULL DEFAULT 0,
  expires_at     TIMESTAMPTZ,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE orders (
  id               SERIAL PRIMARY KEY,
  user_id          INT REFERENCES users(id) ON DELETE SET NULL,
  status           VARCHAR(20) NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','confirmed','shipping','delivered','cancelled')),
  subtotal         NUMERIC(12,0) NOT NULL,
  discount         NUMERIC(12,0) NOT NULL DEFAULT 0,
  shipping_fee     NUMERIC(12,0) NOT NULL DEFAULT 0,
  total            NUMERIC(12,0) NOT NULL,
  coupon_code      VARCHAR(50),
  shipping_name    VARCHAR(150) NOT NULL,
  shipping_phone   VARCHAR(30)  NOT NULL,
  shipping_address TEXT         NOT NULL,
  note             TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  id           SERIAL PRIMARY KEY,
  order_id     INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id   INT REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(255) NOT NULL,   -- lưu tên/giá tại thời điểm mua
  unit_price   NUMERIC(12,0) NOT NULL,
  quantity     INT NOT NULL CHECK (quantity > 0)
);

CREATE TABLE payments (
  id              SERIAL PRIMARY KEY,
  order_id        INT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  method          VARCHAR(20) NOT NULL CHECK (method IN ('cod','bank_transfer','card')),
  amount          NUMERIC(12,0) NOT NULL,
  status          VARCHAR(20) NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','paid','failed','refunded')),
  transaction_ref VARCHAR(100),
  paid_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

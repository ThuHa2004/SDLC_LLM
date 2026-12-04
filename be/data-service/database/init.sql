-- Schema của Studio. Tự chạy lần đầu khi volume mysql_data còn trống.
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,     -- rỗng = tài khoản chỉ đăng nhập bằng Google
  google_sub VARCHAR(64) NULL UNIQUE,      -- mã tài khoản Google đã liên kết
  name VARCHAR(120) NOT NULL,
  role ENUM('admin','user') NOT NULL DEFAULT 'user',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Mỗi cuộc chat = 1 dự án web
CREATE TABLE IF NOT EXISTS conversations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  title VARCHAR(200) NOT NULL DEFAULT 'Cuộc trò chuyện mới',
  status ENUM('interviewing','spec_ready','generating','done') NOT NULL DEFAULT 'interviewing',
  summary TEXT NULL,              -- tóm tắt hội thoại (cache ngữ cảnh)
  preview_port INT NULL,          -- cổng preview cố định của hội thoại
  preview_slug VARCHAR(63) NULL UNIQUE,
  preview_route_status VARCHAR(20) NOT NULL DEFAULT 'inactive',
  preview_active_run_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  conversation_id INT NOT NULL,
  role ENUM('user','assistant','system') NOT NULL,
  content MEDIUMTEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_conv_msg (conversation_id, id),
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Yêu cầu đã thu thập (có phiên bản). Spec mới nhất = version lớn nhất
CREATE TABLE IF NOT EXISTS specs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  conversation_id INT NOT NULL,
  version INT NOT NULL,
  content JSON NOT NULL,
  status ENUM('draft','confirmed') NOT NULL DEFAULT 'draft',
  edited_by_user TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_conv_ver (conversation_id, version),
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Mỗi lần generate = 1 run; cổng/tên project preview gộp luôn vào đây
CREATE TABLE IF NOT EXISTS runs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  conversation_id INT NOT NULL,
  spec_id INT NULL,
  template VARCHAR(60) NOT NULL DEFAULT 'ecommerce_basic',
  request TEXT NULL,               -- yêu cầu sửa của người dùng (NULL = lần tạo đầu)
  status ENUM('queued','planning','coding','testing','starting','running','failed','stopped') NOT NULL DEFAULT 'queued',
  current_agent VARCHAR(30) NULL,
  plan JSON NULL,
  report JSON NULL,
  retry_count INT NOT NULL DEFAULT 0,
  port INT NULL,
  project_name VARCHAR(60) NULL,
  error TEXT NULL,
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (spec_id) REFERENCES specs(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Danh sách file của run (nội dung đọc từ outputs/run_<id>/)
CREATE TABLE IF NOT EXISTS run_files (
  id INT AUTO_INCREMENT PRIMARY KEY,
  run_id INT NOT NULL,
  path VARCHAR(300) NOT NULL,
  kind ENUM('template','generated','edited') NOT NULL DEFAULT 'template',
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Cấu hình hệ thống do admin chỉnh (ưu tiên hơn .env). API key lưu dạng mã hóa.
CREATE TABLE IF NOT EXISTS settings (
  `key` VARCHAR(80) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by INT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Nhật ký thay đổi cấu hình (API key chỉ ghi dạng che)
CREATE TABLE IF NOT EXISTS setting_changes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  `key` VARCHAR(80) NOT NULL,
  old_value TEXT NULL,
  new_value TEXT NULL,
  changed_by INT NULL,
  changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_changed_at (changed_at),
  FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

// Kết nối MySQL của Studio (mysql2/promise)
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'mysql',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || process.env.DB_ROOT_PASS || '',
  database: process.env.DB_NAME || 'studio',
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  // MySQL 8 dùng caching_sha2_password: sau khi MySQL khởi động lại, lần đăng nhập đầu cần lấy khóa RSA
  // của server. mysql2 >= 3.15 mặc định cấm việc này -> lỗi PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED, không kết nối được.
  // Chỉ kết nối trong mạng nội bộ Docker nên cho phép.
  allowPublicKeyRetrieval: true,
});

module.exports = pool;

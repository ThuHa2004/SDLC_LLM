const router = require('express').Router();
const { query } = require('../db');
const { auth, optionalAuth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/role');
const { asyncHandler, HttpError } = require('../middlewares/errorHandler');

const slugify = (s) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

const SELECT = `
  SELECT p.*, c.name AS category_name, c.slug AS category_slug,
    COALESCE(p.sale_price, p.price) AS final_price,
    (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.product_id = p.id) AS rating,
    (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id) AS review_count
  FROM products p LEFT JOIN categories c ON c.id = p.category_id`;

const SORTS = {
  newest: 'p.created_at DESC',
  price_asc: 'COALESCE(p.sale_price, p.price) ASC',
  price_desc: 'COALESCE(p.sale_price, p.price) DESC',
  name: 'p.name ASC',
};

function parseBody(b) {
  const name = (b.name || '').trim();
  const price = Number(b.price);
  const salePrice = b.salePrice === '' || b.salePrice == null ? null : Number(b.salePrice);
  const stock = parseInt(b.stock ?? 0, 10);
  if (!name) throw new HttpError(400, 'Vui lòng nhập tên sản phẩm');
  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'Giá không hợp lệ');
  if (salePrice != null && (!Number.isFinite(salePrice) || salePrice < 0 || salePrice >= price)) {
    throw new HttpError(400, 'Giá khuyến mãi phải nhỏ hơn giá gốc');
  }
  if (!Number.isInteger(stock) || stock < 0) throw new HttpError(400, 'Tồn kho không hợp lệ');
  return {
    name, price, salePrice, stock,
    categoryId: b.categoryId ? Number(b.categoryId) : null,
    description: b.description || null,
    imageUrl: b.imageUrl || null,
    isFeatured: !!b.isFeatured,
    isActive: b.isActive === undefined ? true : !!b.isActive,
  };
}

// Danh sách: tìm kiếm, lọc, sắp xếp, phân trang
router.get('/', optionalAuth, asyncHandler(async (req, res) => {
  const { q, category, minPrice, maxPrice, sort = 'newest', featured } = req.query;
  const page = Math.max(parseInt(req.query.page || 1, 10), 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit || 12, 10), 1), 100);
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };

  const admin = req.user?.role === 'admin' && req.query.includeInactive === '1';
  if (!admin) where.push('p.is_active = TRUE');
  if (q) {
    params.push(`%${q}%`);
    where.push(`(p.name ILIKE $${params.length} OR p.description ILIKE $${params.length})`);
  }
  if (category) {
    if (/^\d+$/.test(category)) add('p.category_id = ?', Number(category));
    else add('c.slug = ?', category);
  }
  if (minPrice) add('COALESCE(p.sale_price, p.price) >= ?', Number(minPrice));
  if (maxPrice) add('COALESCE(p.sale_price, p.price) <= ?', Number(maxPrice));
  if (featured === '1') where.push('p.is_featured = TRUE');

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const order = SORTS[sort] || SORTS.newest;

  const count = await query(
    `SELECT COUNT(*) AS total FROM products p LEFT JOIN categories c ON c.id = p.category_id ${whereSql}`, params);
  const { rows } = await query(
    `${SELECT} ${whereSql} ORDER BY ${order}, p.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
  const total = count.rows[0].total;
  res.json({ items: rows, total, page, limit, totalPages: Math.max(Math.ceil(total / limit), 1) });
}));

// Chi tiết (theo id hoặc slug)
router.get('/:id', optionalAuth, asyncHandler(async (req, res) => {
  const { rows } = await query(`${SELECT} WHERE p.id::text = $1 OR p.slug = $1`, [req.params.id]);
  const p = rows[0];
  if (!p || (!p.isActive && req.user?.role !== 'admin')) throw new HttpError(404, 'Không tìm thấy sản phẩm');
  res.json(p);
}));

// Đánh giá
router.get('/:id/reviews', asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT r.id, r.rating, r.comment, r.created_at, u.full_name
     FROM reviews r JOIN users u ON u.id = r.user_id
     WHERE r.product_id = $1 ORDER BY r.created_at DESC`, [req.params.id]);
  res.json(rows);
}));

router.post('/:id/reviews', auth, asyncHandler(async (req, res) => {
  const rating = parseInt(req.body.rating, 10);
  if (!(rating >= 1 && rating <= 5)) throw new HttpError(400, 'Điểm đánh giá từ 1 đến 5');
  const { rows } = await query(
    `INSERT INTO reviews (product_id, user_id, rating, comment) VALUES ($1,$2,$3,$4)
     ON CONFLICT (product_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment
     RETURNING *`,
    [req.params.id, req.user.id, rating, req.body.comment || null]);
  res.status(201).json(rows[0]);
}));

// Quản trị: thêm / sửa / xóa
router.post('/', auth, requireRole('admin'), asyncHandler(async (req, res) => {
  const d = parseBody(req.body);
  const slug = `${slugify(d.name)}-${Date.now().toString(36)}`;
  const { rows } = await query(
    `INSERT INTO products (category_id,name,slug,description,price,sale_price,stock,image_url,is_featured,is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [d.categoryId, d.name, slug, d.description, d.price, d.salePrice, d.stock, d.imageUrl, d.isFeatured, d.isActive]);
  res.status(201).json(rows[0]);
}));

router.put('/:id', auth, requireRole('admin'), asyncHandler(async (req, res) => {
  const d = parseBody(req.body);
  const { rows } = await query(
    `UPDATE products SET category_id=$1, name=$2, description=$3, price=$4, sale_price=$5, stock=$6,
       image_url=$7, is_featured=$8, is_active=$9 WHERE id=$10 RETURNING *`,
    [d.categoryId, d.name, d.description, d.price, d.salePrice, d.stock, d.imageUrl, d.isFeatured, d.isActive, req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Không tìm thấy sản phẩm');
  res.json(rows[0]);
}));

router.delete('/:id', auth, requireRole('admin'), asyncHandler(async (req, res) => {
  const r = await query('DELETE FROM products WHERE id=$1', [req.params.id]);
  if (!r.rowCount) throw new HttpError(404, 'Không tìm thấy sản phẩm');
  res.json({ message: 'Đã xóa sản phẩm' });
}));

module.exports = router;

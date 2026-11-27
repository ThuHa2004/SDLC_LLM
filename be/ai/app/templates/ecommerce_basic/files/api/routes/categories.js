const router = require('express').Router();
const { query } = require('../db');
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/role');
const { asyncHandler, HttpError } = require('../middlewares/errorHandler');

const slugify = (s) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

router.get('/', asyncHandler(async (req, res) => {
  const { rows } = await query(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active) AS product_count
     FROM categories c ORDER BY c.name`
  );
  res.json(rows);
}));

router.post('/', auth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { name, description } = req.body;
  if (!name || !name.trim()) throw new HttpError(400, 'Vui lòng nhập tên danh mục');
  const { rows } = await query(
    'INSERT INTO categories (name, slug, description) VALUES ($1,$2,$3) RETURNING *',
    [name.trim(), slugify(name), description || null]
  );
  res.status(201).json(rows[0]);
}));

router.put('/:id', auth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { name, description } = req.body;
  if (!name || !name.trim()) throw new HttpError(400, 'Vui lòng nhập tên danh mục');
  const { rows } = await query(
    'UPDATE categories SET name=$1, slug=$2, description=$3 WHERE id=$4 RETURNING *',
    [name.trim(), slugify(name), description || null, req.params.id]
  );
  if (!rows[0]) throw new HttpError(404, 'Không tìm thấy danh mục');
  res.json(rows[0]);
}));

router.delete('/:id', auth, requireRole('admin'), asyncHandler(async (req, res) => {
  const r = await query('DELETE FROM categories WHERE id=$1', [req.params.id]);
  if (!r.rowCount) throw new HttpError(404, 'Không tìm thấy danh mục');
  res.json({ message: 'Đã xóa danh mục' });
}));

module.exports = router;

const router = require('express').Router();
const { query } = require('../db');
const { auth } = require('../middlewares/auth');
const { asyncHandler, HttpError } = require('../middlewares/errorHandler');

router.use(auth);

async function getCart(userId) {
  const { rows } = await query(
    `SELECT ci.product_id, ci.quantity, p.name, p.slug, p.image_url, p.stock,
            p.price, p.sale_price, COALESCE(p.sale_price, p.price) AS unit_price
     FROM cart_items ci JOIN products p ON p.id = ci.product_id
     WHERE ci.user_id = $1 AND p.is_active ORDER BY ci.created_at`, [userId]);
  const subtotal = rows.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const count = rows.reduce((s, i) => s + i.quantity, 0);
  return { items: rows, subtotal, count };
}

async function addItem(userId, productId, quantity) {
  const { rows } = await query('SELECT id, stock, is_active FROM products WHERE id=$1', [productId]);
  const p = rows[0];
  if (!p || !p.isActive) throw new HttpError(404, 'Sản phẩm không tồn tại');
  if (p.stock <= 0) throw new HttpError(400, 'Sản phẩm đã hết hàng');
  await query(
    `INSERT INTO cart_items (user_id, product_id, quantity) VALUES ($1,$2,LEAST($3::int,$4::int))
     ON CONFLICT (user_id, product_id)
     DO UPDATE SET quantity = LEAST(cart_items.quantity + EXCLUDED.quantity, $4::int)`,
    [userId, productId, quantity, p.stock]);
}

router.get('/', asyncHandler(async (req, res) => res.json(await getCart(req.user.id))));

router.post('/items', asyncHandler(async (req, res) => {
  const quantity = Math.max(parseInt(req.body.quantity || 1, 10), 1);
  await addItem(req.user.id, req.body.productId, quantity);
  res.json(await getCart(req.user.id));
}));

// Gộp giỏ hàng khách (localStorage) vào giỏ hàng tài khoản sau khi đăng nhập
router.post('/merge', asyncHandler(async (req, res) => {
  for (const it of req.body.items || []) {
    try { await addItem(req.user.id, it.productId, Math.max(parseInt(it.quantity || 1, 10), 1)); }
    catch { /* bỏ qua sản phẩm lỗi/hết hàng */ }
  }
  res.json(await getCart(req.user.id));
}));

router.put('/items/:productId', asyncHandler(async (req, res) => {
  const quantity = parseInt(req.body.quantity, 10);
  if (!Number.isInteger(quantity)) throw new HttpError(400, 'Số lượng không hợp lệ');
  if (quantity <= 0) {
    await query('DELETE FROM cart_items WHERE user_id=$1 AND product_id=$2', [req.user.id, req.params.productId]);
  } else {
    await query(
      `UPDATE cart_items ci SET quantity = LEAST($3::int, p.stock)
       FROM products p WHERE p.id = ci.product_id AND ci.user_id=$1 AND ci.product_id=$2 AND p.stock > 0`,
      [req.user.id, req.params.productId, quantity]);
  }
  res.json(await getCart(req.user.id));
}));

router.delete('/items/:productId', asyncHandler(async (req, res) => {
  await query('DELETE FROM cart_items WHERE user_id=$1 AND product_id=$2', [req.user.id, req.params.productId]);
  res.json(await getCart(req.user.id));
}));

router.delete('/', asyncHandler(async (req, res) => {
  await query('DELETE FROM cart_items WHERE user_id=$1', [req.user.id]);
  res.json(await getCart(req.user.id));
}));

module.exports = router;

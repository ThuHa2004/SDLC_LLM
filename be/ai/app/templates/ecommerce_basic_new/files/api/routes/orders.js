const router = require('express').Router();
const { query, tx } = require('../db');
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/role');
const { asyncHandler, HttpError } = require('../middlewares/errorHandler');

const SHIPPING_FEE = Number(process.env.SHIPPING_FEE || 30000);
const FREE_SHIP = Number(process.env.FREE_SHIP_THRESHOLD || 500000);
const STATUSES = ['pending', 'confirmed', 'shipping', 'delivered', 'cancelled'];
const METHODS = ['cod', 'bank_transfer', 'card'];

const ORDER_SELECT = `
  SELECT o.*, u.email AS customer_email, u.full_name AS customer_name,
    pay.method AS payment_method, pay.status AS payment_status, pay.transaction_ref,
    COALESCE(json_agg(json_build_object(
      'productId', oi.product_id, 'name', oi.product_name, 'unitPrice', oi.unit_price,
      'quantity', oi.quantity, 'imageUrl', p.image_url) ORDER BY oi.id)
      FILTER (WHERE oi.id IS NOT NULL), '[]'::json) AS items
  FROM orders o
  LEFT JOIN users u ON u.id = o.user_id
  LEFT JOIN payments pay ON pay.order_id = o.id
  LEFT JOIN order_items oi ON oi.order_id = o.id
  LEFT JOIN products p ON p.id = oi.product_id`;
const GROUP = ' GROUP BY o.id, u.id, pay.id';

const fetchOrder = async (id) => (await query(`${ORDER_SELECT} WHERE o.id = $1 ${GROUP}`, [id])).rows[0];

/** Tính giảm giá của mã; ném lỗi nếu mã không hợp lệ */
function evaluateCoupon(c, subtotal) {
  if (!c || !c.isActive) throw new HttpError(400, 'Mã giảm giá không hợp lệ');
  if (c.expiresAt && new Date(c.expiresAt) < new Date()) throw new HttpError(400, 'Mã giảm giá đã hết hạn');
  if (c.maxUses != null && c.usedCount >= c.maxUses) throw new HttpError(400, 'Mã giảm giá đã hết lượt dùng');
  if (subtotal < c.minOrder) throw new HttpError(400, `Đơn tối thiểu ${c.minOrder.toLocaleString('vi-VN')}đ để dùng mã này`);
  const d = c.discountType === 'percent' ? Math.round((subtotal * c.discountValue) / 100) : c.discountValue;
  return Math.min(d, subtotal);
}

const shippingFor = (subtotal) => (subtotal >= FREE_SHIP ? 0 : SHIPPING_FEE);

async function restoreStock(c, orderId) {
  await c.query(
    `UPDATE products p SET stock = p.stock + oi.quantity
     FROM order_items oi WHERE oi.order_id = $1 AND oi.product_id = p.id`, [orderId]);
}

// Cấu hình cho trang thanh toán
router.get('/config', (req, res) => res.json({
  shippingFee: SHIPPING_FEE,
  freeShipThreshold: FREE_SHIP,
  paymentMethods: [
    { id: 'cod', label: 'Thanh toán khi nhận hàng (COD)' },
    { id: 'bank_transfer', label: 'Chuyển khoản ngân hàng', info: process.env.BANK_INFO || 'Vietcombank - 0123456789 - CÔNG TY ABC' },
    { id: 'card', label: 'Thẻ tín dụng / ghi nợ (mô phỏng)' },
  ],
}));

// Kiểm tra mã giảm giá
router.post('/coupon/validate', auth, asyncHandler(async (req, res) => {
  const { code, subtotal } = req.body;
  const { rows } = await query('SELECT * FROM coupons WHERE code = $1', [(code || '').trim().toUpperCase()]);
  const discount = evaluateCoupon(rows[0], Number(subtotal) || 0);
  res.json({ code: rows[0].code, discount });
}));

// Đặt hàng từ giỏ hàng (transaction: khóa tồn kho, trừ kho, xóa giỏ)
router.post('/', auth, asyncHandler(async (req, res) => {
  const { shippingName, shippingPhone, shippingAddress, note, paymentMethod = 'cod', couponCode, productIds } = req.body;
  if (!shippingName || !shippingPhone || !shippingAddress) throw new HttpError(400, 'Vui lòng nhập đủ thông tin giao hàng');
  if (!METHODS.includes(paymentMethod)) throw new HttpError(400, 'Phương thức thanh toán không hợp lệ');

  // productIds: danh sách sản phẩm trong giỏ được chọn để thanh toán (bỏ trống = thanh toán cả giỏ)
  const ids = Array.isArray(productIds) ? productIds.map(Number).filter(Number.isInteger) : null;
  if (ids && ids.length === 0) throw new HttpError(400, 'Vui lòng chọn ít nhất một sản phẩm để thanh toán');

  const orderId = await tx(async (c) => {
    const { rows: items } = await c.query(
      `SELECT ci.product_id, ci.quantity, p.name, p.stock, p.is_active, COALESCE(p.sale_price, p.price) AS unit_price
       FROM cart_items ci JOIN products p ON p.id = ci.product_id
       WHERE ci.user_id = $1 ${ids ? 'AND ci.product_id = ANY($2::int[])' : ''}
       ORDER BY ci.product_id FOR UPDATE OF p`, ids ? [req.user.id, ids] : [req.user.id]);
    if (!items.length) throw new HttpError(400, 'Không có sản phẩm nào để thanh toán');
    for (const i of items) {
      if (!i.isActive || i.stock < i.quantity) {
        throw new HttpError(400, `"${i.name}" không đủ hàng (còn ${i.isActive ? i.stock : 0})`);
      }
    }
    const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);

    let discount = 0;
    let code = null;
    if (couponCode) {
      const { rows } = await c.query('SELECT * FROM coupons WHERE code = $1 FOR UPDATE', [couponCode.trim().toUpperCase()]);
      discount = evaluateCoupon(rows[0], subtotal);
      code = rows[0].code;
      await c.query('UPDATE coupons SET used_count = used_count + 1 WHERE id = $1', [rows[0].id]);
    }
    const shippingFee = shippingFor(subtotal);
    const total = subtotal - discount + shippingFee;

    const { rows: [order] } = await c.query(
      `INSERT INTO orders (user_id, subtotal, discount, shipping_fee, total, coupon_code,
         shipping_name, shipping_phone, shipping_address, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [req.user.id, subtotal, discount, shippingFee, total, code, shippingName, shippingPhone, shippingAddress, note || null]);

    for (const i of items) {
      await c.query('INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity) VALUES ($1,$2,$3,$4,$5)',
        [order.id, i.productId, i.name, i.unitPrice, i.quantity]);
      await c.query('UPDATE products SET stock = stock - $1 WHERE id = $2', [i.quantity, i.productId]);
    }
    await c.query('INSERT INTO payments (order_id, method, amount) VALUES ($1,$2,$3)', [order.id, paymentMethod, total]);
    // chỉ xóa các sản phẩm đã đặt khỏi giỏ, giữ lại những sản phẩm chưa chọn
    await c.query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = ANY($2::int[])', [req.user.id, items.map((i) => i.productId)]);
    return order.id;
  });
  res.status(201).json(await fetchOrder(orderId));
}));

// Đơn hàng của tôi
router.get('/my', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(`${ORDER_SELECT} WHERE o.user_id = $1 ${GROUP} ORDER BY o.id DESC`, [req.user.id]);
  res.json(rows);
}));

// ---- Quản trị ----
router.get('/admin/all', auth, requireRole('admin'), asyncHandler(async (req, res) => {
  const page = Math.max(parseInt(req.query.page || 1, 10), 1);
  const limit = 20;
  const params = [];
  let where = '';
  if (req.query.status && STATUSES.includes(req.query.status)) { params.push(req.query.status); where = 'WHERE o.status = $1'; }
  const total = (await query(`SELECT COUNT(*) AS n FROM orders o ${where}`, params)).rows[0].n;
  const { rows } = await query(
    `${ORDER_SELECT} ${where} ${GROUP} ORDER BY o.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
  res.json({ items: rows, total, page, totalPages: Math.max(Math.ceil(total / limit), 1) });
}));

router.get('/admin/stats', auth, requireRole('admin'), asyncHandler(async (req, res) => {
  const [totals, byStatus, daily, top, low] = await Promise.all([
    query(`SELECT (SELECT COUNT(*) FROM orders) AS orders,
                  (SELECT COALESCE(SUM(amount),0) FROM payments WHERE status='paid') AS revenue,
                  (SELECT COUNT(*) FROM users WHERE role='customer') AS customers,
                  (SELECT COUNT(*) FROM products) AS products`),
    query('SELECT status, COUNT(*) AS count FROM orders GROUP BY status'),
    query(`SELECT to_char(d::date,'DD/MM') AS label,
                  COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'cancelled'),0) AS revenue
           FROM generate_series(current_date - 6, current_date, '1 day') d
           LEFT JOIN orders o ON o.created_at::date = d::date GROUP BY d ORDER BY d`),
    query(`SELECT oi.product_name AS name, SUM(oi.quantity) AS sold FROM order_items oi
           JOIN orders o ON o.id = oi.order_id WHERE o.status <> 'cancelled'
           GROUP BY oi.product_name ORDER BY sold DESC LIMIT 5`),
    query('SELECT id, name, stock FROM products WHERE stock <= 5 AND is_active ORDER BY stock LIMIT 10'),
  ]);
  res.json({ ...totals.rows[0], byStatus: byStatus.rows, daily: daily.rows, topProducts: top.rows, lowStock: low.rows });
}));

router.put('/admin/:id/status', auth, requireRole('admin'), asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Trạng thái không hợp lệ');
  await tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [req.params.id]);
    const order = rows[0];
    if (!order) throw new HttpError(404, 'Không tìm thấy đơn hàng');
    if (order.status === 'cancelled') throw new HttpError(400, 'Đơn đã hủy, không thể đổi trạng thái');
    if (status === 'cancelled') {
      await restoreStock(c, order.id);
      await c.query(`UPDATE payments SET status = CASE WHEN status='paid' THEN 'refunded' ELSE 'failed' END WHERE order_id=$1`, [order.id]);
    }
    if (status === 'delivered') {
      await c.query(`UPDATE payments SET status='paid', paid_at=now() WHERE order_id=$1 AND method='cod' AND status='pending'`, [order.id]);
    }
    await c.query('UPDATE orders SET status = $1 WHERE id = $2', [status, order.id]);
  });
  res.json(await fetchOrder(req.params.id));
}));

// ---- Theo id (đặt cuối để không đè các route cố định ở trên) ----
router.get('/:id', auth, asyncHandler(async (req, res) => {
  const o = await fetchOrder(req.params.id);
  if (!o || (o.userId !== req.user.id && req.user.role !== 'admin')) throw new HttpError(404, 'Không tìm thấy đơn hàng');
  res.json(o);
}));

router.post('/:id/cancel', auth, asyncHandler(async (req, res) => {
  await tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM orders WHERE id=$1 AND user_id=$2 FOR UPDATE', [req.params.id, req.user.id]);
    const order = rows[0];
    if (!order) throw new HttpError(404, 'Không tìm thấy đơn hàng');
    if (order.status !== 'pending') throw new HttpError(400, 'Chỉ có thể hủy đơn đang chờ xác nhận');
    await restoreStock(c, order.id);
    await c.query(`UPDATE payments SET status = CASE WHEN status='paid' THEN 'refunded' ELSE 'failed' END WHERE order_id=$1`, [order.id]);
    await c.query(`UPDATE orders SET status='cancelled' WHERE id=$1`, [order.id]);
  });
  res.json(await fetchOrder(req.params.id));
}));

module.exports = router;

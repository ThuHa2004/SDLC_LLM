const router = require('express').Router();
const { query } = require('../db');
const { auth } = require('../middlewares/auth');
const { requireRole } = require('../middlewares/role');
const { asyncHandler, HttpError } = require('../middlewares/errorHandler');

router.use(auth);

async function loadPayment(orderId, user) {
  const { rows } = await query(
    `SELECT pay.*, o.user_id, o.status AS order_status FROM payments pay
     JOIN orders o ON o.id = pay.order_id WHERE pay.order_id = $1`, [orderId]);
  const p = rows[0];
  if (!p || (p.userId !== user.id && user.role !== 'admin')) throw new HttpError(404, 'Không tìm thấy thanh toán');
  return p;
}

router.get('/:orderId', asyncHandler(async (req, res) => res.json(await loadPayment(req.params.orderId, req.user))));

// Thanh toán thẻ (MÔ PHỎNG). Thay phần này bằng cổng thật (VNPay, MoMo, Stripe...) khi lên production.
// Thẻ test: 4000000000000002 -> bị từ chối, thẻ khác -> thành công.
router.post('/:orderId/pay', asyncHandler(async (req, res) => {
  const p = await loadPayment(req.params.orderId, req.user);
  if (p.method !== 'card') throw new HttpError(400, 'Đơn này không thanh toán bằng thẻ');
  if (p.status === 'paid') throw new HttpError(400, 'Đơn đã được thanh toán');
  if (p.orderStatus === 'cancelled') throw new HttpError(400, 'Đơn đã hủy');
  const card = String(req.body.cardNumber || '').replace(/\s/g, '');
  if (!/^\d{12,19}$/.test(card)) throw new HttpError(400, 'Số thẻ không hợp lệ');
  if (card === '4000000000000002') {
    await query(`UPDATE payments SET status='failed' WHERE order_id=$1`, [p.orderId]);
    throw new HttpError(402, 'Thẻ bị từ chối. Vui lòng dùng thẻ khác');
  }
  const ref = 'MOCK-' + Math.random().toString(36).slice(2, 10).toUpperCase();
  const { rows } = await query(
    `UPDATE payments SET status='paid', paid_at=now(), transaction_ref=$2 WHERE order_id=$1 RETURNING *`, [p.orderId, ref]);
  res.json(rows[0]);
}));

// Admin xác nhận đã nhận tiền chuyển khoản / đổi trạng thái thanh toán
router.put('/:orderId/status', requireRole('admin'), asyncHandler(async (req, res) => {
  const { status, transactionRef } = req.body;
  if (!['pending', 'paid', 'failed', 'refunded'].includes(status)) throw new HttpError(400, 'Trạng thái không hợp lệ');
  const { rows } = await query(
    `UPDATE payments SET status=$2, transaction_ref=COALESCE($3, transaction_ref),
       paid_at = CASE WHEN $2='paid' THEN now() ELSE paid_at END
     WHERE order_id=$1 RETURNING *`, [req.params.orderId, status, transactionRef || null]);
  if (!rows[0]) throw new HttpError(404, 'Không tìm thấy thanh toán');
  res.json(rows[0]);
}));

module.exports = router;

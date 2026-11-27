const { Pool, types } = require('pg');

// NUMERIC -> number, BIGINT (COUNT/SUM) -> number
types.setTypeParser(1700, (v) => parseFloat(v));
types.setTypeParser(20, (v) => parseInt(v, 10));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://shop:shop_pass@localhost:5432/shop',
});

// snake_case -> camelCase để API trả JSON thống nhất
const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const camelRow = (row) => {
  const o = {};
  for (const k of Object.keys(row)) o[camel(k)] = row[k];
  return o;
};
const wrap = (runner) => ({
  query: async (text, params) => {
    const r = await runner.query(text, params);
    r.rows = r.rows.map(camelRow);
    return r;
  },
});

const base = wrap(pool);

/** Chạy nhiều câu lệnh trong 1 transaction. fn nhận client có .query() */
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(wrap(client));
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { pool, query: base.query, tx };

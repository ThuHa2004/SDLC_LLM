const app = require('./app');
const { pool } = require('./db');

const PORT = process.env.PORT || 4000;

async function waitForDb(retries = 20) {
  for (let i = 1; i <= retries; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      console.log(`Chờ database... (${i}/${retries})`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('Không kết nối được database');
}

waitForDb()
  .then(() => app.listen(PORT, () => console.log(`API chạy tại http://localhost:${PORT}`)))
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });

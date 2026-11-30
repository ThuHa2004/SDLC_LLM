require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true }));
app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/products', require('./routes/products'));
app.use('/api/cart', require('./routes/cart'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/payments', require('./routes/payments'));

// Tự động nạp route tùy biến: routes/custom/<tên>.js  ->  /api/custom/<tên>
const customDir = path.join(__dirname, 'routes', 'custom');
if (fs.existsSync(customDir)) {
  fs.readdirSync(customDir)
    .filter((f) => f.endsWith('.js'))
    .forEach((f) => app.use(`/api/custom/${path.basename(f, '.js')}`, require(path.join(customDir, f))));
}

app.use(notFound);
app.use(errorHandler);

module.exports = app;

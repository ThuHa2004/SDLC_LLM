import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { loadPublicConfig } from './api/client.js';
import './styles.css';

// Nạp cấu hình công khai (mẫu địa chỉ web xem trước) trước khi vẽ giao diện
loadPublicConfig().finally(() => createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>
));

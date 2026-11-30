import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api } from '../api/client';
import { useAuth } from './AuthContext';

const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);

const LS = 'guest_cart';
const SEL = 'cart_selected';
const readLocal = () => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch { return []; } };
const saveLocal = (items) => localStorage.setItem(LS, JSON.stringify(items));
const readSelected = () => { try { return JSON.parse(sessionStorage.getItem(SEL)) || []; } catch { return []; } };

/**
 * Giỏ hàng: khách chưa đăng nhập lưu ở localStorage; sau khi đăng nhập
 * được gộp lên server. `selected` là danh sách sản phẩm được tích chọn để thanh toán.
 */
export function CartProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [items, setItems] = useState(readLocal);
  const [selected, setSelected] = useState(readSelected);

  useEffect(() => { sessionStorage.setItem(SEL, JSON.stringify(selected)); }, [selected]);

  const refresh = useCallback(async () => {
    const d = await api('/cart');
    setItems(d.items);
  }, []);

  useEffect(() => {
    if (!userId) { setItems(readLocal()); return; }
    (async () => {
      try {
        const local = readLocal();
        if (local.length) {
          await api('/cart/merge', { method: 'POST', body: { items: local.map((i) => ({ productId: i.productId, quantity: i.quantity })) } });
          localStorage.removeItem(LS);
        }
        await refresh();
      } catch (e) { console.error(e); }
    })();
  }, [userId, refresh]);

  // Thêm vào giỏ: sản phẩm vừa thêm được tích chọn sẵn
  const add = async (product, quantity = 1) => {
    if (userId) {
      const d = await api('/cart/items', { method: 'POST', body: { productId: product.id, quantity } });
      setItems(d.items);
    } else {
      const next = [...items];
      const found = next.find((i) => i.productId === product.id);
      if (found) found.quantity = Math.min(found.quantity + quantity, product.stock);
      else next.push({ productId: product.id, name: product.name, slug: product.slug, imageUrl: product.imageUrl,
        unitPrice: product.finalPrice ?? product.salePrice ?? product.price, stock: product.stock, quantity: Math.min(quantity, product.stock) });
      saveLocal(next); setItems(next);
    }
    setSelected((prev) => (prev.includes(product.id) ? prev : [...prev, product.id]));
  };

  // Mua ngay: chỉ chọn đúng sản phẩm này để thanh toán, các món khác trong giỏ giữ nguyên
  const buyNow = async (product, quantity = 1) => {
    await add(product, quantity);
    setSelected([product.id]);
  };

  const setQty = async (productId, quantity) => {
    if (userId) {
      const d = await api(`/cart/items/${productId}`, { method: 'PUT', body: { quantity } });
      return setItems(d.items);
    }
    const next = items.map((i) => (i.productId === productId ? { ...i, quantity: Math.min(quantity, i.stock) } : i)).filter((i) => i.quantity > 0);
    saveLocal(next); setItems(next);
  };

  const remove = async (productId) => {
    await setQty(productId, 0);
    setSelected((prev) => prev.filter((id) => id !== productId));
  };

  const toggle = (productId) =>
    setSelected((prev) => (prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]));
  const selectAll = (on) => setSelected(on ? items.map((i) => i.productId) : []);

  const count = items.reduce((s, i) => s + i.quantity, 0);
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const selectedItems = items.filter((i) => selected.includes(i.productId));
  const selectedSubtotal = selectedItems.reduce((s, i) => s + i.unitPrice * i.quantity, 0);

  return (
    <CartContext.Provider value={{ items, count, subtotal, selected, selectedItems, selectedSubtotal,
      add, buyNow, setQty, remove, toggle, selectAll, refresh }}>
      {children}
    </CartContext.Provider>
  );
}

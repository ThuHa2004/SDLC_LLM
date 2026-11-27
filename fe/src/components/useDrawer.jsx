import { useEffect, useState } from 'react';

// Quản lý ngăn kéo mobile: đóng bằng Esc, khoá cuộn nền khi mở,
// và tự đóng khi bấm vào phần tử khớp `closeOn` (vd link trong sidebar).
export default function useDrawer(closeOn = '') {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.body.classList.toggle('drawer-open', open);
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onClick = (e) => { if (closeOn && e.target.closest(closeOn)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
      document.body.classList.remove('drawer-open');
    };
  }, [open, closeOn]);

  return { open, setOpen, toggle: () => setOpen((o) => !o), close: () => setOpen(false) };
}

export const BurgerIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 6h16M4 12h16M4 18h16" />
  </svg>
);
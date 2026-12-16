import { useEffect } from 'react';

export const SHOP_NAME = 'Mahana Boutique & Tailors';
const HOME_TITLE = typeof document === 'undefined' ? SHOP_NAME : document.title;
// The browser tab title of a page; put back to the site's own title when the page is left.
export function useTitle(title) {
  useEffect(() => { if (title) document.title = title; return () => { document.title = HOME_TITLE } }, [title]);
}

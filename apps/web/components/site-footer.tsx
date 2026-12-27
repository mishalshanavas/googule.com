'use client';

import { usePathname } from 'next/navigation';
import { FOOTER } from '../../../packages/shared/copy';

export function SiteFooter() {
  const path = usePathname();
  if (path.startsWith('/create') || path.startsWith('/edit')) return null;
  return <footer className="site-footer">
    <div className="footer-links">
      {path !== '/' && <div className="footer-left"><a href="/">Home</a></div>}
      <div className="footer-right">
        <span>{FOOTER}</span>
      </div>
    </div>
  </footer>;
}

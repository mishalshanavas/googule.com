'use client';

import { usePathname } from 'next/navigation';
import { FOOTER } from '../../../packages/shared/copy';

export function SiteFooter() {
  const path = usePathname();
  if (path.startsWith('/admin') || path.startsWith('/create') || path.startsWith('/edit')) return null;
  if (path.startsWith('/search')) return <footer className="site-footer search-footer">
    <p>{FOOTER}</p>
    <nav aria-label="Footer" className="footer-links">
      <a href="/">Home</a>
      <a href="/create">Create a profile</a>
      <a href="#search-top">Back to top</a>
    </nav>
  </footer>;
  return <footer className="site-footer">
    <div className="footer-links">
      {path !== '/' && <div className="footer-left"><a href="/">Home</a></div>}
      <div className="footer-right">
        <span>{FOOTER}</span>
      </div>
    </div>
  </footer>;
}

'use client';

import { usePathname } from 'next/navigation';
import { FOOTER } from '../../../packages/shared/copy';

export function SiteFooter() {
  const path = usePathname();
  if (path.startsWith('/create') || path.startsWith('/edit')) return null;
  return <footer className="site-footer">
    <div className="footer-country">Googule parody search</div>
    <div className="footer-links">
      <div className="footer-left">
        {path !== '/search' && path !== '/search/' && <a href="/create">Create a profile</a>}
        <a href="/">Search</a>
        <a href="/search">Profiles</a>
      </div>
      <div className="footer-right">
        <span>{FOOTER}</span>
      </div>
    </div>
  </footer>;
}

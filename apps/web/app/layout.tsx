import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { FOOTER } from '../../../packages/shared/copy';
import './style.css';

export const metadata: Metadata = {
  title: { default: 'Googule', template: '%s · Googule' },
  description: 'Search for a name or create a parody search profile.',
  referrer: 'no-referrer',
};

// Run before hydration and before loading the optional verification widget.
const readEditLink = `(() => {
  const match = /^\\/edit\\/([0-9a-f-]{36})\\/?$/.exec(location.pathname);
  if (!match) return;
  const params = new URLSearchParams(location.search);
  if (!params.has('token')) return;
  const token = params.get('token');
  window.googuleEditToken = token;
  history.replaceState(history.state, '', location.pathname);
  try {
    if (/^[A-Za-z0-9_-]{43}$/.test(token)) sessionStorage.setItem('edit:' + match[1], token);
    else sessionStorage.removeItem('edit:' + match[1]);
  } catch {}
})();`;

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><head>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#ffffff" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
    <link href="https://fonts.googleapis.com/css2?family=Google+Sans:opsz,wght@17..18,400..700&display=swap" rel="stylesheet" />
    <script dangerouslySetInnerHTML={{ __html: readEditLink }} />
  </head>
    <body>
      {children}
      <footer className="site-footer">
        <div className="footer-country">Googule parody search</div>
        <div className="footer-links">
          <div className="footer-left">
            <a href="/create">Create a profile</a>
            <a href="/">Search</a>
            <a href="/search">Profiles</a>
          </div>
          <div className="footer-right">
            <span>{FOOTER}</span>
          </div>
        </div>
      </footer>
    </body>
  </html>;
}

import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SiteFooter } from '../components/site-footer';
import '@fontsource/google-sans/latin-400.css';
import '@fontsource/google-sans/latin-500.css';
import './style.css';

export const metadata: Metadata = {
  title: { default: 'Googule', template: '%s · Googule' },
  description: 'Create a parody search for a question, claim or name and share your custom results.',
  referrer: 'no-referrer',
};

// Run before hydration and before loading the optional verification widget.
const readEditLink = `(() => {
  const match = /^\\/edit\\/([0-9a-f-]{36})\\/?$/.exec(location.pathname);
  if (!match) return;
  const params = new URLSearchParams(location.hash.slice(1) || location.search);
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
    <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400..700&display=swap" rel="stylesheet" />
    <script dangerouslySetInnerHTML={{ __html: readEditLink }} />
  </head>
    <body>
      {children}
      <SiteFooter />
    </body>
  </html>;
}

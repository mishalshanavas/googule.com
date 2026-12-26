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
  return <html lang="en"><head><script dangerouslySetInnerHTML={{ __html: readEditLink }} /></head>
    <body>{children}<footer>{FOOTER}</footer></body>
  </html>;
}

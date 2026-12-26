'use client';

import Script from 'next/script';
import { useEffect, useRef, useState } from 'react';

type Action = 'create' | 'report' | 'upload';
type Widget = {
  render: (node: HTMLElement, options: {
    sitekey: string;
    action: Action;
    callback: (token: string) => void;
    'expired-callback': () => void;
    'error-callback': () => void;
    'timeout-callback': () => void;
    size: 'flexible';
  }) => string;
  remove: (id: string) => void;
};

declare global {
  interface Window { turnstile?: Widget; googuleEditToken?: string }
}

export function Challenge({ action, onToken }: { action: Action; onToken: (token: string) => void }) {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const local = process.env.NODE_ENV === 'development' && !key;
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (local) {
      onToken('local-development');
      return;
    }
    const widget = window.turnstile;
    if (!key || !widget || !container.current || !loaded) return;
    const clear = () => onToken('');
    const id = widget.render(container.current, {
      sitekey: key, action, callback: onToken,
      'expired-callback': clear, 'timeout-callback': clear,
      'error-callback': () => { clear(); setFailed(true); }, size: 'flexible',
    });
    return () => { widget.remove(id); onToken(''); };
  }, [action, key, loaded, local, onToken]);

  if (local) return null;
  if (!key) return <p role="alert">Verification is unavailable.</p>;
  return <>
    <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onReady={() => setLoaded(true)} onError={() => setFailed(true)} />
    <div ref={container} className="challenge" />
    {failed && <p role="alert">Verification could not load. Reload and try again.</p>}
  </>;
}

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
  reset: (id: string) => void;
};

declare global {
  interface Window { turnstile?: Widget; googuleEditToken?: string }
}

export function Challenge({ action, onToken }: { action: Action; onToken: (token: string) => void }) {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const local = process.env.NODE_ENV === 'development';
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    if (local) {
      onToken('local-development');
      return;
    }
    const widget = window.turnstile;
    if (!key || !widget || !container.current || !loaded) return;
    const clear = () => onToken('');
    const id = widget.render(container.current, {
      sitekey: key, action,
      callback: (token) => { setFailed(false); onToken(token); },
      'expired-callback': clear,
      'timeout-callback': () => { clear(); setFailed(true); },
      'error-callback': () => { clear(); setFailed(true); }, size: 'flexible',
    });
    widgetId.current = id;
    return () => {
      widgetId.current = null;
      widget.remove(id);
      onToken('');
    };
  }, [action, key, loaded, local, onToken]);

  function retry() {
    if (!window.turnstile || widgetId.current === null) {
      window.location.reload();
      return;
    }
    setFailed(false);
    onToken('');
    window.turnstile.reset(widgetId.current);
  }

  if (local) return null;
  if (!key) return <p role="alert">Verification is unavailable.</p>;
  return <>
    <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onReady={() => setLoaded(true)} onError={() => setFailed(true)} />
    <div ref={container} className="challenge" />
    {failed && <div role="alert">
      <p>Verification couldn’t finish.</p>
      <button type="button" className="secondary" onClick={retry}>Retry verification</button>
    </div>}
  </>;
}

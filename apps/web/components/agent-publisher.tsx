'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { publishPrompt } from '../../../packages/shared/profile-draft';
import { write } from './api';
import { Challenge } from './challenge';

export function AgentPublisher({ name, aliases, source, fun, disabled, onBusy }: {
  name: string; aliases: string[]; source: string; fun: string[]; disabled: boolean; onBusy: (busy: boolean) => void;
}) {
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [grant, setGrant] = useState<{ pass: string; expiresAt: number }>();
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const signature = JSON.stringify([name, aliases, source, fun]);
  const validGrant = grant && grant.expiresAt > Date.now() + 60000;

  async function copy() {
    setBusy(true);
    onBusy(true);
    setError('');
    setCopied('');
    setManual('');
    try {
      let current = grant;
      if (!current || current.expiresAt <= Date.now() + 60000) {
        try {
          current = await write<{ pass: string; expiresAt: number }>('/api/agent/grant', { challenge });
          setGrant(current);
        } finally {
          setChallenge('');
          setAttempt(value => value + 1);
        }
      }
      const prompt = publishPrompt(location.origin, current.pass, name, source, fun, aliases);
      try {
        await navigator.clipboard.writeText(prompt);
        setCopied(signature);
      } catch {
        setManual(prompt);
        setCopied(signature);
      }
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); onBusy(false); }
  }

  return <>
    <p>Share the prompt with a trusted agent. It can publish one profile within 30 minutes. Review the draft in chat and save the private edit link.</p>
    {!validGrant && <Challenge key={attempt} action="create" onToken={setChallenge} />}
    <div className="editor-actions">
      <button type="button" className="solid" onClick={copy} disabled={disabled || busy || (!challenge && !validGrant)}>
        {copied === signature && !manual ? <Check size={16}/> : <Copy size={16}/>}
        {busy ? 'Preparing…' : copied === signature && !manual ? 'Prompt copied' : 'Copy agent prompt'}
      </button>
      {validGrant && <button type="button" disabled={busy} onClick={() => { setGrant(undefined); setCopied(''); setManual(''); }}>New pass</button>}
    </div>
    {manual && copied === signature && <textarea aria-label="Private agent prompt" rows={6} readOnly onFocus={e => e.currentTarget.select()} value={manual} />}
    {error && <p role="alert">{error}</p>}
  </>;
}

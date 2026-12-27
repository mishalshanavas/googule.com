'use client';

import { useState } from 'react';
import { Check, Copy, LockKeyhole, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { publishPrompt } from '../../../packages/shared/profile-draft';
import { write } from './api';
import { Challenge } from './challenge';

export function AgentPublisher({ name, source, fun }: { name: string; source: string; fun: boolean }) {
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [grant, setGrant] = useState<{ pass: string; expiresAt: number }>();
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const signature = JSON.stringify([name, source, fun]);

  async function copy() {
    setBusy(true);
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
      const prompt = publishPrompt(location.origin, current.pass, name, source, fun);
      try {
        await navigator.clipboard.writeText(prompt);
        setCopied(signature);
      } catch {
        setManual(prompt);
      }
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="agent-publisher">
    <Challenge key={attempt} action="create" onToken={setChallenge} />
    <div className="agent-actions">
      <Button type="button" onClick={copy} disabled={busy || (!challenge && !grant)}>
        {copied === signature ? <Check /> : <Copy />}{busy ? 'Preparing…' : copied === signature ? 'Prompt copied' : 'Copy agent prompt'}
      </Button>
      {grant && <button type="button" onClick={() => { setGrant(undefined); setCopied(''); setManual(''); }}>New pass</button>}
    </div>
    <p className="pass-note"><LockKeyhole size={14}/>Share only with a trusted agent. The prompt can publish one profile within 30 minutes.</p>
    {copied === signature && <p role="status">Paste into your agent. It will ask you to approve the profile and photo before publishing.</p>}
    {manual && <textarea aria-label="Private agent prompt" readOnly onFocus={e => e.currentTarget.select()} value={manual} />}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function AgentGuide() {
  return <aside className="agent-guide">
    <h2>How it works</h2>
    <ol>
      <li><strong>Copy the prompt</strong><p>Add a public link or a short bio, or share it with your agent later.</p></li>
      <li><strong>Send it to your agent</strong><p>Use an agent with web and HTTP access. Attach a profile photo if you like.</p></li>
      <li><strong>Review and publish</strong><p>Check the draft in your chat. Save the private edit link your agent returns.</p></li>
    </ol>
    <details><summary><Terminal size={15}/>Publishing API</summary>
      <code>POST /api/agent/profiles</code>
      <p>The prompt includes the request format and a one-use pass. Photos are reviewed before they appear publicly.</p>
    </details>
  </aside>;
}

'use client';

import { useState } from 'react';
import { ArrowRight, ChevronDown, Copy, LoaderCircle, Sparkles } from 'lucide-react';
import { agentPrompt, playfulResults, type DraftPreview } from '../../../packages/shared/profile-draft';
import { write } from './api';
import { AgentPublisher } from './agent-publisher';
import { Challenge } from './challenge';

export function ProfileAssistant({ mode, name, aliases, onApply, onBusy, taken }: {
  mode: 'manual' | 'ai' | 'agent';
  name: string;
  aliases: string[];
  onApply: (draft: DraftPreview) => boolean;
  onBusy: (busy: boolean) => void;
  taken: boolean;
}) {
  const [source, setSource] = useState('');
  const [response, setResponse] = useState('');
  const [fun, setFun] = useState<string[]>([]);
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const agent = mode === 'agent';
  const prompt = agentPrompt(name, source);

  async function prepare() {
    if (busy) return;
    setBusy(true);
    onBusy(true);
    setError('');
    try {
      const data = await write<DraftPreview>('/api/profile-draft', agent ? { import: response } : { name, source, challenge });
      if (onApply({ ...data, name: name.trim() || data.name })) setResponse('');
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      if (!agent) { setChallenge(''); setAttempt(value => value + 1); }
      setBusy(false);
      onBusy(false);
    }
  }

  if (mode === 'manual') return null;
  return <section className="editor-fields">
      <label htmlFor="draft-source">{agent ? 'Public links or bio (optional)' : 'Portfolio link or bio'}</label>
      <textarea id="draft-source" rows={5} maxLength={6000} value={source} disabled={busy}
        placeholder={agent ? 'Paste a portfolio link or describe your work and interests.' : 'Paste a link or tell us what makes you legendary…'}
        onChange={event => { setSource(event.target.value); setError(''); }} />
      {agent ? <>
        <details className="playful-results">
          <summary>Playful results {fun.length > 0 && '(' + fun.length + ')'} <ChevronDown size={15}/></summary>
          <div className="playful-options">
            {playfulResults(name).map(({ id, label }) => <label className="option" key={id}>
              <input type="checkbox" checked={fun.includes(id)} disabled={busy}
                onChange={event => setFun(event.target.checked ? [...fun, id] : fun.filter(value => value !== id))}/>
              {label}
            </label>)}
          </div>
        </details>
        <AgentPublisher name={name} aliases={aliases} source={source} fun={fun} disabled={busy || taken} onBusy={onBusy}/>
        <details className="optional-fields">
          <summary>Import JSON <ChevronDown size={16}/></summary>
          <div className="editor-fields">
            <p>For agents without HTTP access, copy this prompt and paste the JSON response below.</p>
            <button type="button" disabled={busy} onClick={async () => {
              try { await navigator.clipboard.writeText(prompt); setCopied(prompt); }
              catch { setError('Select the prompt below to copy it manually.'); }
            }}><Copy size={16}/>{copied === prompt ? 'Copied' : 'Copy draft prompt'}</button>
            <details><summary>View prompt <ChevronDown size={16}/></summary><pre>{prompt}</pre></details>
            <textarea value={response} disabled={busy} onChange={event => { setResponse(event.target.value); setError(''); }}
              aria-label="Agent JSON" placeholder="Paste the JSON response here" rows={5} maxLength={15000} />
            <button type="button" className="solid" disabled={busy || !response.trim()} onClick={prepare}>
              {busy ? 'Checking…' : 'Review import'}
            </button>
          </div>
        </details>
      </> : <>
        <p>Use up to three public links. Googule AI looks for a photo and sends your bio and page links to OpenAI.</p>
        <Challenge action="draft" key={attempt} onToken={setChallenge} />
        <div className="editor-actions">
          <button type="button" className="solid" disabled={busy || !challenge || !source.trim() || taken} onClick={prepare}>
            {busy ? <><LoaderCircle className="draft-spinner" size={16}/>Creating profile…</> :
              <><Sparkles size={16}/>Generate draft <ArrowRight size={16}/></>}
          </button>
        </div>
      </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

'use client';

import { useState } from 'react';
import { LoaderCircle, Sparkles } from 'lucide-react';
import type { DraftPreview } from '../../../packages/shared/profile-draft';
import { write } from './api';
import { Challenge } from './challenge';

export function ProfileAssistant({ mode, name, onApply, onBusy, taken }: {
  mode: 'manual' | 'ai';
  name: string;
  onApply: (draft: DraftPreview) => boolean;
  onBusy: (busy: boolean) => void;
  taken: boolean;
}) {
  const [source, setSource] = useState('');
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function prepare() {
    if (busy) return;
    setBusy(true);
    onBusy(true);
    setError('');
    try {
      const data = await write<DraftPreview>('/api/profile-draft', { name, source, challenge });
      onApply({ ...data, name: name.trim() || data.name });
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setChallenge('');
      setAttempt(value => value + 1);
      setBusy(false);
      onBusy(false);
    }
  }

  if (mode === 'manual') return null;
  return <section className="editor-fields">
      <label htmlFor="draft-source">Portfolio link or bio</label>
      <textarea id="draft-source" rows={4} maxLength={6000} value={source} disabled={busy}
        placeholder="Share your portfolio or describe your work, projects and recent news"
        onChange={event => { setSource(event.target.value); setError(''); }} />
      <p>Add up to three public links. Googule AI looks for photos and may follow two related links. Your bio, links and short page excerpts go to OpenAI.</p>
      <Challenge action="draft" key={attempt} onToken={setChallenge} />
      <div className="editor-actions">
        <button type="button" className="solid" disabled={busy || !challenge || !source.trim() || taken} onClick={prepare}>
          {busy ? <><LoaderCircle className="draft-spinner" size={16}/>Creating profile…</> :
            <><Sparkles size={16}/>Generate with Googule AI</>}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
  </section>;
}

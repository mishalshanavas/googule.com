'use client';

import { useState } from 'react';
import { ArrowRight, Check, Copy, LoaderCircle, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { agentPrompt, spoonRace, type ProfileDraft } from '../../../packages/shared/profile-draft';
import { MAX_RESULTS } from '../../../packages/shared/profile';
import { write } from './api';
import { AgentPublisher } from './agent-publisher';
import { Challenge } from './challenge';

export function ProfileAssistant({ name, onApply, populated, agent }: {
  agent: boolean; name: string; onApply: (draft: ProfileDraft) => void; populated: boolean;
}) {

  const [source, setSource] = useState('');
  const [response, setResponse] = useState('');
  const [fun, setFun] = useState(true);
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState<ProfileDraft>();

  const prompt = agentPrompt(name, source);

  async function prepare() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await write<ProfileDraft>('/api/profile-draft', agent ? { import: response } : { name, source, challenge });
      setDraft(data);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      if (!agent) { setChallenge(''); setAttempt(value => value + 1); }
      setBusy(false);
    }
  }

  const title = name.trim() || draft?.name || '';
  const append = fun && draft && draft.results.length < MAX_RESULTS;
  const results = draft ? [...draft.results, ...(append ? [spoonRace(title)] : [])] : [];
  return <section className="draft-box" id="assistant" aria-label="Profile assistant">
    <div className="draft-heading"><h2>{agent ? 'Publish with your agent' : 'Generate a draft'}</h2></div>
    {!draft ? <>
        <Label htmlFor="draft-source">Portfolio, social links or bio{agent && ' (optional)'}</Label>
        <Textarea id="draft-source" rows={3} maxLength={6000} value={source} disabled={busy}
          placeholder="https://yourportfolio.com or paste a few lines about your work, projects and interests…"
          onChange={event => { setSource(event.target.value); setCopied(false); }} />
        <Label className="fun-option"><Checkbox checked={fun} onCheckedChange={value => setFun(value === true)} />
          Add a playful spoon race win as the last result
        </Label>
        {agent ? <>
          <AgentPublisher name={name} source={source} fun={fun}/>
          <details className="import-option"><summary>Import JSON instead</summary>
          <p>For agents without HTTP access, use a draft-only prompt and paste the response here.</p>
          <div className="agent-actions">
            <Button type="button" variant="outline" onClick={async () => {
              try { await navigator.clipboard.writeText(prompt); setCopied(true); }
              catch { setError('Open the prompt below and copy it manually.'); }
            }}>{copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy draft-only prompt'}</Button>
            <details><summary>View prompt</summary><pre>{prompt}</pre></details>
          </div>
          <Textarea value={response} onChange={event => setResponse(event.target.value)} aria-label="Agent JSON"
            placeholder="Paste the JSON response here" maxLength={15000} />
          <Button type="button" variant="outline" disabled={busy || !response.trim()} onClick={prepare}>Review import</Button>
          </details>
        </> : <>
          <p>Use up to three public HTTPS links. If a page requires sign-in, paste the relevant text. Your input goes to OpenAI.</p>
          <Challenge action="draft" key={attempt} onToken={setChallenge} />
        <Button className="draft-submit" type="button" disabled={busy || !challenge || !source.trim()} onClick={prepare}>
          {busy ? <><LoaderCircle className="spin-draft" />Preparing draft…</> : <>Generate draft<ArrowRight /></>}
        </Button>
        </>}
      </> : <>
        <div className="draft-review">
          <h3>{title}</h3>
          {draft.panel && <><strong>{draft.panel.subtitle}</strong><p>{draft.panel.description}</p>
            {draft.panel.facts?.map(({label, value}, i) => <p key={i}><b>{label}</b> · {value}</p>)}</>}
          {results.map((result, i) => <details key={i}><summary>{result.title}</summary>
            <small>{result.displayUrl}</small><p>{result.snippet}</p></details>)}
        </div>
        <p>Check the details and sources. {populated && 'Applying replaces the current results and panel. '}You can edit everything before publishing.</p>
        <div className="flex gap-2">
          <Button type="button" onClick={() => {
            onApply({ ...draft, name: title, results });
            setDraft(undefined); setResponse(''); setCopied(false);
          }}>Apply draft <Check /></Button>
          <Button type="button" variant="outline" onClick={() => setDraft(undefined)}>Back</Button>
        </div>
      </>}
      {draft && draft.results.length < MAX_RESULTS && <Label className="fun-option">
        <Checkbox checked={fun} onCheckedChange={value => setFun(value === true)} />
        <Trophy size={15} />End with a playful school spoon race win
      </Label>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>;
}

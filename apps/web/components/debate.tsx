'use client';

import { ChevronDown, Copy, Sparkles, Volume2, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { STORIES_PER_PAGE, debatePath, type Debate, type Side } from '../../../packages/shared/debate';
import { write } from './api';
import { QuestionList, ResultCards } from './results';
import { Challenge } from './challenge';

const activeKey = 'googule-active-debate';
const ownerKey = (id: string) => 'googule-debate-owner:' + id;

export function storedDebate() {
  try { return localStorage.getItem(activeKey); } catch { return null; }
}

export function rememberDebate(id: string) {
  try { localStorage.setItem(activeKey, id); } catch { /* Storage may be disabled. */ }
}

export function forgetDebate(id: string) {
  try {
    if (storedDebate() === id) localStorage.removeItem(activeKey);
    localStorage.removeItem(ownerKey(id));
  } catch { /* Storage may be disabled. */ }
}

export function DebatePublish({ topic, side, onCancel }: { topic: string; side: Side; onCancel: () => void }) {
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submission = useRef<{ id: string; token: string } | null>(null);
  const running = useRef(false);

  useEffect(() => {
    if (!challenge || error || running.current) return;
    running.current = true;
    setBusy(true);
    submission.current ??= {
      id: crypto.randomUUID(),
      token: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
    };
    const { id, token } = submission.current;
    void write<{ debate: Debate }>('/api/stances', { id, topic, side, challenge }, 'POST', token)
      .then(({ debate }) => {
        rememberDebate(debate.id);
        let path = debatePath(debate.id);
        try { localStorage.setItem(ownerKey(debate.id), token); } catch { path += '#owner=' + token; }
        location.assign(path);
      })
      .catch((failure: Error) => {
        setError(failure.message);
        setChallenge('');
        setBusy(false);
        running.current = false;
      });
  }, [challenge, error, topic, side]);

  return <section className="search-overview debate-publish" aria-labelledby="publish-debate-heading">
    <header className="overview-header"><h2 id="publish-debate-heading"><Sparkles size={17} aria-hidden="true" /> Preparing AI overview</h2></header>
    <p className="overview-summary">{side === 'yes' ? 'For' : 'Against'} · {topic}</p>
    {error ? <p className="error" role="alert">{error}</p> :
      <><Challenge key={attempt} action="stance" onToken={setChallenge} />
        <p role="status">{busy ? 'Preparing your argument…' : 'Complete verification to publish your debate.'}</p></>}
    <div className="actions">
      {error && <button type="button" className="primary" onClick={() => { setAttempt(value => value + 1); setError(''); }}>Retry</button>}
      {!busy && <button type="button" className="text-button" onClick={onCancel}>Cancel</button>}
    </div>
  </section>;
}

const publications = ['field-notes.example', 'cloud-atlas.example', 'second-wind.example',
  'daily-lens.example', 'curious-mind.example', 'open-window.example', 'the-notebook.example', 'bright-side.example',
  'the-daily-detail.example', 'fresh-angle.example', 'open-book.example', 'clear-view.example'];



export function DebateOverview({ debate, onEnd, page = 1 }: { debate: Debate; onEnd: () => void; page?: number }) {
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [ending, setEnding] = useState(false);

  useEffect(() => {
    const fragment = new URLSearchParams(location.hash.slice(1)).get('owner');
    if (fragment) history.replaceState(history.state, '', location.pathname + location.search);
    try {
      setToken(localStorage.getItem(ownerKey(debate.id)) ?? fragment);
    } catch {
      setToken(fragment);
    }
  }, [debate.id]);

  async function end() {
    if (!token || ending) return;
    setEnding(true);
    setError('');
    try {
      await write('/api/stances/' + debate.id, {}, 'PUT', token);
      setToken(null);
      onEnd();
    } catch (failure) {
      setError((failure as Error).message);
      setEnding(false);
    }
  }

  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const speech = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    const body = content.current!;
    const observer = new ResizeObserver(() => setClipped(body.scrollHeight > 244));
    observer.observe(body);
    return () => {
      observer.disconnect();
      if (speech.current) window.speechSynthesis.cancel();
    };
  }, []);

  function readAloud() {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setStatus('Read aloud is unavailable in this browser.');
      return;
    }
    if (speech.current) {
      speech.current = null;
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    setStatus('');
    const voice = new SpeechSynthesisUtterance([debate.opening, ...debate.points].join(' '));
    speech.current = voice;
    voice.onend = voice.onerror = (event: Event) => {
      if (speech.current !== voice) return;
      speech.current = null;
      setSpeaking(false);
      if (event.type === 'error') setStatus('Couldn’t play this summary.');
    };
    setSpeaking(true);
    window.speechSynthesis.speak(voice);
  }

  const takeaway = debate.opening.match(/^(?:Yes\. |No\. )?.*?[.!?](?=\s|$)/u)?.[0] ?? debate.opening;
  const hasPhoto = /\bpineapples?\b/i.test(debate.topic);
  const deadline = new Date(debate.expiresAt);
  const [more, setMore] = useState<Debate['stories']>();
  const [pageError, setPageError] = useState('');
  const [retry, setRetry] = useState(0);
  const needsPage = page === 2 && debate.stories?.length === STORIES_PER_PAGE && !more;
  useEffect(() => {
    if (!needsPage) return;
    let cancelled = false;
    setPageError('');
    async function load() {
      for (let attempt = 0; attempt < 16 && !cancelled; attempt++) {
        const result = await write<{ stories?: Debate['stories']; pending?: boolean }>(
          '/api/stances/' + debate.id + '?page=2', {});
        if (cancelled) return;
        if (result.stories) return setMore(result.stories);
        if (!result.pending) break;
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
      if (!cancelled) setPageError('Results are taking longer than expected.');
    }
    void load().catch(error => { if (!cancelled) setPageError(error.message); });
    return () => { cancelled = true; };
  }, [needsPage, debate.id, retry]);

  const first: NonNullable<Debate['stories']> = debate.stories?.length ? debate.stories : (debate.points.length ? debate.points : [debate.opening])
    .map((snippet, index) => ({
      title: ['A closer look at ', 'Another perspective on ', 'Making sense of '][index] + debate.topic,
      snippet,
    }));
  const stories = more ? first.concat(more) : first;
  const start = (page - 1) * STORIES_PER_PAGE;
  const results = stories.map((story, index) => ({
    title: story.title.replace(/^[^:]{2,48}:\s+(?=.{12})/u, ''),
    snippet: story.snippet,
    displayUrl: publications[index] + '/opinion',
  }));
  const visible = results.slice(start, start + STORIES_PER_PAGE);
  const questions = stories.slice(start, start + 4).map((story, index) => ({
    question: story.question || [
      'What is the main point about “' + debate.topic + '”?',
      'What is another example?', 'How does this work in practice?', 'What else is worth considering?',
    ][index],
    answer: story.snippet,
  }));
  return <>
    <section className="answer-overview" aria-labelledby="debate-heading">
      <header className="overview-header">
        <h2 id="debate-heading"><Sparkles size={20} aria-hidden="true" /> AI Overview</h2>
        <button type="button" className="answer-audio" onClick={readAloud}
          aria-label={speaking ? 'Stop reading' : 'Read aloud'}>
          {speaking ? <Square size={12} fill="currentColor" /> : <Volume2 size={16} />}
        </button>
        <button className="search-input-action" type="button" title="Copy summary" aria-label="Copy summary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText([debate.opening, ...debate.points].join('\n'));
              setStatus('Summary copied.');
            } catch { setStatus('Select the summary text to copy it.'); }
          }}><Copy size={17} aria-hidden="true" /></button>
      </header>
      <div id="answer-content" className={clipped && !expanded ? 'answer-preview' : undefined}>
        <div ref={content} className="answer-body">
          {hasPhoto && <img className="answer-photo" src="/pineapple.jpg" alt="Pineapple" width={116} height={116} />}
          <p className="answer-lead"><mark>{takeaway}</mark>{debate.opening.slice(takeaway.length)}</p>
          {!!debate.points.length && <>
            <h3>Quick breakdown</h3>
            <ul className="debate-points">
              {debate.points.map((point, index) => {
                const label = point.match(/^[^:]{2,36}:(?=\s)/u)?.[0];
                return <li key={index}>{label ? <><strong>{label}</strong>{point.slice(label.length)}</> : point}</li>;
              })}
            </ul>
          </>}
        </div>
        {expanded && <div className="answer-meta">
          <span>{debate.side === 'yes' ? 'For' : 'Against'} · Ends <time dateTime={deadline.toISOString()}>
            {deadline.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
          </time></span>
          {token && <button type="button" className="text-button" disabled={ending} onClick={end}>End debate</button>}
        </div>}
      </div>
      <button type="button" className="answer-more" aria-expanded={expanded}
        aria-controls="answer-content" onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Show less' : 'Show more'} <ChevronDown size={17} aria-hidden="true" />
      </button>
      {status && <p className="overview-status" role="status">{status}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
    <section className="results-column supporting-results" id="supporting-results" aria-label="Supporting results">
      {needsPage && (pageError
        ? <p role="alert">{pageError} <button className="text-button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>
        : <p role="status">Loading more results…</p>)}
      <ResultCards results={visible.slice(0, 2)} start={start} query={debate.topic} />
      <QuestionList key={page} questions={questions} />
      {visible.length > 2 && <ResultCards results={visible.slice(2)} start={start + 2} query={debate.topic} />}
    </section>
  </>;
}

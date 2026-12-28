'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DISPLAY_URL_PATTERN, firstName, ID_PATTERN, MAX_ALIASES, MAX_NAME_LENGTH, MAX_RESULTS, RESULT_CATEGORIES, normalizeName, profilePath, searchPath, uniqueKeywords, type EditProfile, type Lookup, type Panel, type Profile, type Result } from '../../../packages/shared/profile';
import { copyText, responseData, write } from './api';
import { Challenge } from './challenge';
import { KnowledgePanel, ResultCards, resultSite } from './results';
import { ArrowDown, ArrowUp, ArrowLeft, ArrowRight, Download, Check, ChevronDown, Copy, Eye, ImageIcon, PenLine, Plus, Search, Trash2, X } from 'lucide-react';
import { ProfileAssistant } from './profile-assistant';
import { playfulResults, type DraftPreview, type DraftPhoto } from '../../../packages/shared/profile-draft';
import { ProfileDashboard } from './profile-dashboard';

const emptyResult: Result = { title: '', displayUrl: '', snippet: '' };
const emptyPanel: Panel = { title: '', description: '' };

async function webp(file: File) {
  if (!/^image\/(?:jpeg|png|webp|avif)$/.test(file.type) || file.size > 12_000_000) {
    throw new Error('Choose a JPG, PNG, WebP or AVIF image under 12 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    for (const max of [600, 480, 360, 260, 180]) {
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) break;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.65, 0.48]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
        if (blob?.type === 'image/webp' && blob.size < 100_000) return blob;
      }
    }
  } finally { bitmap.close(); }
  throw new Error('Could not resize the image to WebP under 100 KB. Try a smaller photo.');
}

function getEditToken(id: string) {
  const token = window.googuleEditToken;
  delete window.googuleEditToken;
  try {
    const fromSession = sessionStorage.getItem('edit:' + id);
    return token ?? fromSession ?? '';
  } catch { return token ?? ''; }
}

export function Editor({ editing = false }: { editing?: boolean }) {
  const [mode, setMode] = useState<'agent' | 'ai' | 'manual'>(editing ? 'manual' : 'ai');
  const [review, setReview] = useState(false);
  const [suggestions, setSuggestions] = useState<DraftPhoto[]>([]);
  const [selected, setSelected] = useState<DraftPhoto>();
  const [generated, setGenerated] = useState(false);
  const [active, setActive] = useState(editing ? -1 : 0);
  const [filter, setFilter] = useState('');
  const [importError, setImportError] = useState('');
  const [assisting, setAssisting] = useState(false);
  const [checkedName, setCheckedName] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const manual = mode === 'manual';
  const [name, setName] = useState('');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [tagText, setTagText] = useState('');
  const [profile, setProfile] = useState<Profile>({ results: [{ ...emptyResult }] });
  const [loaded, setLoaded] = useState(false);
  const [token, setToken] = useState('');
  const [edit, setEdit] = useState<EditProfile>();
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [pendingFile, setPendingFile] = useState<Blob>();
  const [savedPreview, setSavedPreview] = useState<Blob>();
  const [preview, setPreview] = useState('');
  const [publishPhoto, setPublishPhoto] = useState(false);
  const [removal, setRemoval] = useState(false);
  const [busy, setBusy] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [availability, setAvailability] = useState<Lookup['status'] | 'checking' | 'unknown'>();
  const initialToken = useRef<string | null>(null);
  const query = normalizeName(name);
  const savedKeywords = uniqueKeywords(keywords, query);
  const additions = tagText.split(',').map(value => value.trim().replace(/^"(.*)"$/, '$1'));
  // Saving includes the current input even if the user skips Add keyword.
  const aliases = uniqueKeywords([...savedKeywords, ...additions], query);
  const tagError = aliases.length > MAX_ALIASES ? 'Use up to ' + MAX_ALIASES + ' keywords.'
    : aliases.some(tag => tag.length > MAX_NAME_LENGTH || tag.startsWith('#') || !/[\p{L}\p{N}]/u.test(tag))
      ? 'Use letters or numbers in each keyword, up to ' + MAX_NAME_LENGTH + ' characters. Leave out the leading #.' : '';
  function addKeywords() {
    if (tagError || busy || assisting || aliases.length === savedKeywords.length) return;
    setKeywords(aliases);
    setTagText('');
    document.getElementById('search-tags')?.focus();
  }

  useEffect(() => {
    if (editing || !query || link) {
      setAvailability(undefined);
      return;
    }
    setAvailability('checking');
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/profile' + searchPath(query).slice('/search'.length) + '&check=1', {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        const result = await responseData<Pick<Lookup, 'status'>>(response);
        if (!controller.signal.aborted) {
          setCheckedName(query);
          setAvailability(result.status);
        }
      } catch {
        if (!controller.signal.aborted) {
          setCheckedName(query);
          setAvailability('unknown');
        }
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [editing, query, link]);

  useEffect(() => {
    if (!editing) {
      setName(firstName(new URLSearchParams(location.search)).slice(0, MAX_NAME_LENGTH));
      setLoaded(true);
      return;
    }
    const id = location.pathname.split('/')[2] ?? '';
    const editToken = initialToken.current ?? (initialToken.current = getEditToken(id));
    if (!ID_PATTERN.test(id) || !editToken) {
      setError('Open the private edit link you saved when you created this profile.');
      setLoaded(true);
      return;
    }
    setToken(editToken);
    const controller = new AbortController();
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        const response = await fetch('/api/edit/' + id, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
          cache: 'no-store', headers: { 'x-googule-edit-token': editToken },
        });
        const data = await responseData<EditProfile>(response);
        if (controller.signal.aborted) return;
        setEdit(data);
        setName(data.name);
        setKeywords(data.aliases ?? []);
        setTagText('');
        setProfile(data.profile);
      } catch (err) {
        if (!controller.signal.aborted) setError((err as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoaded(true);
      }
    });
    return () => controller.abort();
  }, [editing]);

  useEffect(() => {
    const file = pendingFile ?? savedPreview;
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingFile, savedPreview]);

  function setResult(index: number, key: keyof Result, value: string) {
    setProfile((current) => ({ ...current, results: current.results.map((result, position) =>
      position === index ? { ...result, [key]: value } : result) }));
  }

  function moveResult(index: number, direction: -1 | 1) {
    const results = [...profile.results];
    const target = index + direction;
    [results[index], results[target]] = [results[target], results[index]];
    setProfile({ ...profile, results });
    setFilter('');
    setActive(target);
  }

  function setPanel<K extends keyof Panel>(key: K, value: Panel[K]) {
    setProfile((current) => ({ ...current, panel: { ...(current.panel ?? emptyPanel), [key]: value } }));
  }

  async function choosePhoto(file?: File) {
    setError('');
    if (!file) return;
    setProcessing(true);
    try {
      setPendingFile(await webp(file));
      setSelected(undefined);
      setRemoval(false);
    }
    catch (err) { setError((err as Error).message); }
    finally { setProcessing(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!manual || tagError || busy) return;
    if (!review) {
      for (const input of event.currentTarget.querySelectorAll<HTMLInputElement>('input[id^="url-"]')) {
        input.setCustomValidity(DISPLAY_URL_PATTERN.test(input.value.trim()) ? '' : 'Enter a domain or web address.');
      }
      const invalid = event.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:invalid, textarea:invalid');
      if (invalid) {
        setFilter('');
        const row = invalid.closest<HTMLElement>('.result-record');
        if (row) {
          row.hidden = false;
          setActive(Number(row.dataset.index));
        }
        for (let details = invalid.closest('details'); details; details = details.parentElement?.closest('details') ?? null) {
          details.open = true;
        }
        invalid.reportValidity();
        return;
      }
      if (!query || taken || processing || !profile.results.length) return;
      setError('');
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      if (!editing || submitter?.getAttribute('value') !== 'save') {
        setReview(true);
        return;
      }
    }
    if (!canSave) return;
    const invalidName = event.currentTarget.querySelector<HTMLInputElement>('#profile-name:invalid');
    if (invalidName) {
      invalidName.reportValidity();
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const photoBase64 = pendingFile ? await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('Could not read the photo. Choose it again.'));
        reader.readAsDataURL(pendingFile);
      }) : undefined;
      if (edit) {
        const updated = await write<Pick<EditProfile, 'revision' | 'photo'>>('/api/profile/' + edit.id, {
          profile, aliases, revision: edit.revision, photoBase64, removePhoto: removal, publishPhoto: publishPhoto && !removal,
        }, 'PUT', token);
        setEdit({ ...edit, ...updated, photo: updated.photo, profile, aliases });
        if (photoBase64) setSavedPreview(pendingFile);
        else if (removal) setSavedPreview(undefined);
        setPendingFile(undefined);
        setRemoval(false);
        setReview(false);
        setPublishPhoto(false);
        setMessage('Changes saved.');
      } else {
        const created = await write<{ editLink: string }>('/api/profile', { name, profile, aliases, photoBase64, challenge });
        setLink(created.editLink);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChallenge('');
      setAttempt((value) => value + 1);
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!loaded) return;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [loaded, mode, review, link]);

  const photo = removal ? undefined : preview || (edit?.photo === 'approved' ? '/api/photo' + searchPath(name).slice(7) : undefined);

  const title = link ? 'Profile published' : review ? 'Review profile' : editing ? 'Edit profile' : 'Create a profile';
  const status = query && !editing ? (checkedName === query && availability ? availability : 'checking') : undefined;
  const taken = status === 'published' || status === 'unavailable';
  const canSave = !!query && !busy && !processing && !taken && !tagError && status !== 'checking' && !link && (editing || !!challenge);
  const publicUrl = profilePath(name);
  const availabilityText = {
    checking: 'Checking availability…',
    missing: 'Available',
    published: 'Already taken. Try a more specific name.',
    unavailable: 'Unavailable. Try a more specific name.',
    unknown: 'Availability will be checked when you publish.',
  };

  async function importFile(file: File) {
    setImportError('');
    setAssisting(true);
    try {
      if (file.size > 32 * 1024) throw new Error('Choose a profile JSON file under 32 KB.');
      const draft = await write<DraftPreview>('/api/profile-draft', { import: await file.text() });
      applyDraft(draft);
    } catch (failure) {
      setImportError((failure as Error).message);
    } finally {
      setAssisting(false);
    }
  }

  function exportFile() {
    const json = JSON.stringify({ name, ...profile }, null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'googule-profile.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const matching = profile.results.map(result =>
    [result.title, result.displayUrl, result.snippet].some(text => text.toLowerCase().includes(filter.trim().toLowerCase())));
  const populated = !!profile.panel || profile.results.some(result => result.title || result.snippet || result.displayUrl || result.date || result.category);
  const panel = profile.panel;
  const facts = panel?.facts ?? [];
  const extras = playfulResults(name).filter(({ result }) => !profile.results.some(item => item.displayUrl === result.displayUrl));

  function selectPhoto(item?: DraftPhoto) {
    setSelected(item);
    setPendingFile(item && new Blob([Uint8Array.from(atob(item.base64), char => char.charCodeAt(0))], { type: 'image/webp' }));
  }

  function applyDraft(draft: DraftPreview) {
    if ((populated || pendingFile) && !window.confirm('Replace your current profile and photo with this draft?')) return false;
    setSuggestions(draft.photos ?? []);
    selectPhoto(draft.photos?.length === 1 ? draft.photos[0] : undefined);
    setFilter('');
    setGenerated(true);
    setReview(true);
    setName(draft.name);
    setProfile({ results: draft.results, panel: draft.panel });
    setMode('manual');
    setActive(-1);
    setError('');
    return true;
  }

  function addResult(result: Result) {
    const first = profile.results[0];
    const blank = profile.results.length === 1 && !first.title && !first.displayUrl && !first.snippet && !first.date && !first.category;
    const results = blank && result.title ? [result] : [...profile.results, result];
    setProfile({ ...profile, results });
    setFilter('');
    if (!review) {
      setActive(results.length - 1);
      requestAnimationFrame(() => document.getElementById('title-' + (results.length - 1))?.focus());
    }
  }

  const nameField = <div className="editor-field">
    <div className="editor-row">
      <label htmlFor="profile-name">Name or topic{!manual && ' (optional)'}</label>
      <span id="availability" role="status">{editing ? 'Read only' : status && availabilityText[status]}</span>
    </div>
    <input id="profile-name" aria-describedby="availability" aria-invalid={taken} placeholder="e.g. Nova Rook"
      required={manual} pattern={/^(?!\s*#).*[\p{L}\p{N}].*$/u.source} readOnly={editing}
      disabled={assisting || busy} maxLength={MAX_NAME_LENGTH} value={name} onChange={event => setName(event.target.value)} />
  </div>;
  const tagsField = <div className="editor-field search-tags">
    <div className="editor-row">
      <label htmlFor="search-tags">Additional keywords</label>
      <span>{aliases.length} / {MAX_ALIASES}</span>
    </div>
    <div className="keyword-entry">
      <input id="search-tags" value={tagText} autoComplete="off" spellCheck={false} disabled={busy || assisting}
        placeholder="Nickname, username or phrase" aria-describedby="tag-help" aria-invalid={!!tagError}
        onChange={event => setTagText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            addKeywords();
          }
        }} />
      <button className="outline-action" type="button" onClick={addKeywords}
        disabled={busy || assisting || !!tagError || aliases.length === savedKeywords.length}>Add keyword</button>
    </div>
    <p id="tag-help">{tagText.trim() && aliases.length === savedKeywords.length
      ? 'This name or keyword is already included.' : 'People can search for these phrases. Separate multiple phrases with commas.'}</p>
    {savedKeywords.length > 0 && <div className="keyword-list">
      {savedKeywords.map(keyword => <button type="button" key={keyword} disabled={busy || assisting}
        aria-label={'Remove keyword ' + keyword} onClick={() => {
          setKeywords(savedKeywords.filter(item => item !== keyword));
          setMessage('');
          setError('');
        }}>{keyword}<X size={13}/></button>)}
    </div>}
    {tagError && <p role="alert">{tagError}</p>}
  </div>;
  const playfulMenu = profile.results.length < MAX_RESULTS && extras.length > 0 && <details className="playful-results">
    <summary>Playful results <ChevronDown size={15}/></summary>
    <div className="playful-options">
      {extras.map(({ id, label, result }) => <button type="button" key={id} disabled={busy} onClick={() => addResult(result)}>
        <Plus size={15}/>{label}
      </button>)}
    </div>
  </details>;

  const displayName = panel?.title && normalizeName(panel.title) === query ? panel.title : name;
  return <ProfileDashboard mode={mode} editing={editing} locked={!loaded || (editing && !edit)}
    published={!!link} review={review} disabled={busy || assisting || processing} importFile={importFile}
    select={next => { setMode(next); setReview(false); setImportError(''); setError(''); }}>
      <div className="desk-intro">
        <h1 ref={heading} tabIndex={-1}>{editing && edit && !review && !link ? displayName : title}</h1>
        {populated && query && <button className="outline-action" type="button" onClick={exportFile}
          title="Download profile text without the photo, keywords or private link"><Download size={15}/>Export JSON</button>}
      </div>
      {importError && <p role="alert">{importError}</p>}
      {!loaded ? <p role="status">Loading…</p> : link ? <section className="published-profile">
        <p>Your results are online. {pendingFile && 'Your photo is public.'}</p>
        <div className="editor-actions">
          <a className="solid" href={publicUrl}>Open search page <ArrowRight size={16}/></a>
          <button onClick={async () => setMessage(await copyText(location.origin + publicUrl))}><Copy size={16}/>Copy search link</button>
        </div>
        <h2>Private edit link</h2>
        <p>Save this link to edit your keywords, results, knowledge panel and photo later. Anyone with the link can make changes. Your published name is fixed.</p>
        <input aria-label="Private edit link" id="private-link" readOnly value={link} onFocus={event => event.currentTarget.select()} />
        <div className="editor-actions">
          <button onClick={async () => setMessage(await copyText(link))}><Copy size={16}/>Copy edit link</button>
          <a href={link}>Edit profile <ArrowRight size={16}/></a>
        </div>
        <p role="status">{message}</p>
      </section> : editing && !edit ? <p role="alert">{error}</p> : <form noValidate inert={busy} aria-busy={busy} onSubmit={save} onChange={() => {
        setMessage('');
        setError('');
      }}>
        {review ? <section className="profile-review">
          {generated ? nameField : <div className="review-query"><Search size={18}/>{name.trim()}</div>}
          {tagsField}
          {generated && <>
            <div className="photo-choice">
              {photo && <img src={photo} alt="Selected profile photo" width={72} height={72}/>}
              <div>
                <h2>{photo ? 'Profile photo' : 'Add a photo'}</h2>
                <p>{selected ? selected.source.replace(/^www\./, '') : photo ? 'Uploaded photo' : suggestions.length ? 'Choose a photo below.' : 'Upload a photo from your device.'}</p>
              </div>
              {photo && <button type="button" disabled={busy || processing} onClick={() => selectPhoto()}>Remove</button>}
              <label className="photo-upload">{photo ? 'Replace' : 'Upload'}
                <input type="file" className="sr-only" aria-label="Upload profile photo" accept="image/jpeg,image/png,image/webp,image/avif"
                  disabled={processing || busy} onChange={event => { void choosePhoto(event.target.files?.[0]); event.currentTarget.value = ''; }}/>
              </label>
            </div>
            {suggestions.length > 0 && !photo && <div className="draft-photos">
              {suggestions.map((item, index) => <button type="button" key={index} disabled={busy || processing} onClick={() => selectPhoto(item)}>
                <img src={'data:image/webp;base64,' + item.base64} alt={'Photo ' + (index + 1)} />
                {item.source}
              </button>)}
            </div>}
            {playfulMenu}
          </>}
          <KnowledgePanel panel={panel} photo={generated ? undefined : photo} photoLabel="Profile photo preview" />
          {processing && <p role="status">Resizing photo…</p>}
          {(pendingFile || (publishPhoto && !removal)) && <p>This photo will be public when you {editing ? 'save' : 'publish'}.</p>}
          <ResultCards results={profile.results} query={query} />
          {!editing && <Challenge key={attempt} action="create" onToken={setChallenge} />}
          {taken && <p role="alert">{availabilityText[status]}</p>}
          {error && <p role="alert">{error}</p>}
          <div className="editor-actions">
            <button type="button" disabled={busy || processing} onClick={() => { setReview(false); setError(''); }}>
              <PenLine size={16}/>{generated ? 'Edit profile' : 'Back to editor'}
            </button>
            <button type="submit" className="solid" disabled={!canSave}>
              {busy ? 'Saving…' : editing ? 'Save changes' : 'Publish profile'} <Check size={16}/>
            </button>
          </div>
        </section> : <>
          <section className="identity" id="identity">
            {nameField}
            {tagsField}
          </section>
          {!editing && <ProfileAssistant mode={mode} name={name} aliases={aliases} onApply={applyDraft} onBusy={setAssisting} taken={taken || !!tagError}/>}
          {!manual && populated && <button className="resume-draft" type="button" disabled={assisting}
            onClick={() => { setMode('manual'); setError(''); }}>
            <ArrowLeft size={16}/>Return to your draft
          </button>}
          {manual && <>
            <section className="result-fields" id="results">
              <div className="editor-row result-tools">
                <h2>Search results <small>{profile.results.length} / {MAX_RESULTS}</small></h2>
                {profile.results.length > 1 && <label className="result-filter"><Search size={15}/>
                  <input type="search" placeholder="Filter search results" aria-label="Filter search results"
                    value={filter} onChange={event => { setFilter(event.target.value); setActive(-1); }}/></label>}
                <button className="solid" type="button" disabled={profile.results.length >= MAX_RESULTS}
                  onClick={() => addResult({ ...emptyResult })}><Plus size={16}/>Add result</button>
              </div>
              {profile.results.length > 1 && <>
                <div className="record-columns" aria-hidden="true"><span>Title</span><span>Source</span><span>Category</span><span>Actions</span></div>
                {!matching.some(Boolean) && <p role="status">No matching results. <button type="button" onClick={() => setFilter('')}>Clear filter</button></p>}
              </>}
              {profile.results.map((result, index) => <div className="result-record" key={index} data-index={index}
                hidden={profile.results.length > 1 && !matching[index] && index !== active}>
                <details className="result-entry" open={profile.results.length === 1 || active === index}>
                <summary onClick={event => { event.preventDefault(); setActive(active === index ? -1 : index); }}>
                  <span><ChevronDown size={15}/>{resultSite(result.displayUrl) && <img alt="" width={16} height={16} src={resultSite(result.displayUrl)?.favicon}/>}
                    <span>{result.title || 'Result ' + (index + 1)}</span></span>
                  <span>{result.displayUrl || 'No address'}</span>
                  <span>{result.category ? RESULT_CATEGORIES[result.category] : 'General'}</span>
                </summary>
                <div className="editor-fields">
                  <div className="editor-field">
                    <label htmlFor={'title-' + index}>Title</label>
                    <input id={'title-' + index} required pattern={/.*\S.*/.source} maxLength={100} placeholder="Nova Rook | Graphic designer"
                      value={result.title} onChange={event => setResult(index, 'title', event.target.value)} />
                  </div>
                  <div className="editor-field">
                    <label htmlFor={'url-' + index}>Display URL</label>
                    <input id={'url-' + index} required maxLength={180} placeholder="portfolio.example/work"
                      value={result.displayUrl} onChange={event => setResult(index, 'displayUrl', event.target.value)} />
                  </div>
                  <div className="editor-field">
                    <label htmlFor={'snippet-' + index}>Snippet</label>
                    <textarea id={'snippet-' + index} required rows={3} maxLength={320} placeholder="Describe what this result is about."
                      value={result.snippet} onChange={event => setResult(index, 'snippet', event.target.value)} />
                  </div>
                  <details className="extra-fields">
                    <summary>Category and date <ChevronDown size={15}/></summary>
                    <div className="editor-pair">
                      <label>Category<select value={result.category ?? ''} onChange={event => setResult(index, 'category', event.target.value)}>
                        <option value="">General</option>
                        {Object.entries(RESULT_CATEGORIES).map(([category, label]) => <option key={category} value={category}>{label}</option>)}
                      </select></label>
                      <label>Date (optional)<input type="date" value={result.date ?? ''} onChange={event => setResult(index, 'date', event.target.value)} /></label>
                    </div>
                  </details>
                </div>
                </details>
                <div className="result-controls">
                  <button type="button" aria-label="Move result up" disabled={index === 0} onClick={() => moveResult(index, -1)}><ArrowUp size={16}/></button>
                  <button type="button" aria-label="Move result down" disabled={index === profile.results.length - 1} onClick={() => moveResult(index, 1)}><ArrowDown size={16}/></button>
                  <button type="button" aria-label="Remove result" onClick={() => {
                    setProfile({ ...profile, results: profile.results.filter((_, i) => i !== index) });
                    setActive(-1);
                    setFilter('');
                  }}><Trash2 size={16}/></button>
                </div>
              </div>)}
              {!profile.results.length && <p role="alert">Add at least one search result.</p>}
              {playfulMenu}
            </section>
            <details id="photo" className="optional-fields">
              <summary><ImageIcon size={17}/>Profile photo <span>{pendingFile ? 'Selected' : removal ? 'Removing' : edit?.photo === 'pending' ? (publishPhoto ? 'Publish on save' : 'Private') : edit?.photo === 'approved' ? 'Public' : 'Optional'}</span><ChevronDown size={16}/></summary>
              <div className="editor-fields">
                <p>Photos are public once saved. Choose a JPG, PNG, WebP or AVIF under 12 MB.</p>
                <input aria-label="Choose a photo" id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={processing}
                  onChange={event => { void choosePhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} />
                {processing && <p role="status">Resizing photo…</p>}
                {pendingFile && <div className="editor-row">
                  {preview && <img src={preview} alt="Selected photo" width={64} height={64}/>}
                  <button type="button" disabled={processing} onClick={() => selectPhoto()}>Clear selection</button>
                </div>}
                {edit?.photo && !pendingFile && <div className="editor-row">
                  {removal ? <p>Photo will be removed on save.</p> : edit.photo === 'pending' ?
                    <label className="option"><input type="checkbox" checked={publishPhoto}
                      onChange={event => setPublishPhoto(event.target.checked)} />Publish my existing photo when I save</label>
                    : <p>Photo is public.</p>}
                  <button type="button" disabled={processing} onClick={() => setRemoval(!removal)}>{removal ? 'Undo removal' : 'Remove photo'}</button>
                </div>}
              </div>
            </details>
            <details id="panel" className="optional-fields">
              <summary><Search size={17}/>Knowledge panel <span>{panel ? 'Added' : 'Optional'}</span><ChevronDown size={16}/></summary>
              <div className="editor-fields">
                <label className="option"><input type="checkbox" checked={!!panel} onChange={event => setProfile({
                  ...profile, panel: event.target.checked ? { ...emptyPanel, title: name.trim() } : undefined,
                })}/>Show a summary beside the results</label>
                {panel && <>
                  <label>Panel title<input required pattern={/.*\S.*/.source} maxLength={100} value={panel.title} onChange={event => setPanel('title', event.target.value)} /></label>
                  <label>Subtitle (optional)<input maxLength={100} value={panel.subtitle ?? ''} onChange={event => setPanel('subtitle', event.target.value)} /></label>
                  <label>Description<textarea required maxLength={600} rows={3} value={panel.description} onChange={event => setPanel('description', event.target.value)} /></label>
                  {facts.map((fact, index) => <div className="fact-row" key={index}>
                    <input aria-label={'Fact ' + (index + 1) + ' label'} placeholder="Label" required pattern={/.*\S.*/.source} maxLength={60}
                      value={fact.label} onChange={event => setPanel('facts', facts.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} />
                    <input aria-label={'Fact ' + (index + 1) + ' value'} placeholder="Value" required pattern={/.*\S.*/.source} maxLength={180}
                      value={fact.value} onChange={event => setPanel('facts', facts.map((item, i) => i === index ? { ...item, value: event.target.value } : item))} />
                    <button type="button" aria-label={'Remove fact ' + (index + 1)} onClick={() => setPanel('facts', facts.filter((_, i) => i !== index))}><Trash2 size={16}/></button>
                  </div>)}
                  {facts.length < 10 && <button type="button" onClick={() => setPanel('facts', [...facts, { label: '', value: '' }])}><Plus size={16}/>Add fact</button>}
                </>}
              </div>
            </details>
            {error && <p role="alert">{error}</p>}
            <p role="status">{message}</p>
            <div className="editor-actions">
              {editing && <a href={publicUrl}>View search</a>}
              <button className={editing ? undefined : 'solid'} type="submit" disabled={taken || !!tagError || processing || !profile.results.length}>
                <Eye size={17}/>{editing ? 'Preview' : 'Review profile'}
              </button>
              {editing && <button className="solid" type="submit" value="save" disabled={!canSave || !profile.results.length}>
                {busy ? 'Saving…' : 'Save changes'} <Check size={16}/>
              </button>}
            </div>
          </>}
        </>}
      </form>}
  </ProfileDashboard>;
}

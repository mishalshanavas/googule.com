'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { firstName, ID_PATTERN, MAX_ALIASES, MAX_NAME_LENGTH, MAX_RESULTS, PAGE_SIZE, RESULT_CATEGORIES, normalizeName, phraseKey, profilePath, searchPath, type EditProfile, type Lookup, type Panel, type Profile, type Result } from '../../../packages/shared/profile';
import { copyText, responseData, write } from './api';
import { Challenge } from './challenge';
import { KnowledgePanel, ResultCards } from './results';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ArrowDown, ArrowUp, Check, Eye, ImageIcon, PanelRight, Plus, Search, Trash2 } from 'lucide-react';
import { Brand } from './brand';

const emptyResult: Result = { title: '', displayUrl: 'digest.example', snippet: '' };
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
  const [name, setName] = useState('');
  const [alternates, setAlternates] = useState('');
  const [profile, setProfile] = useState<Profile>({ results: [{ ...emptyResult }] });
  const [loaded, setLoaded] = useState(false);
  const [token, setToken] = useState('');
  const [edit, setEdit] = useState<EditProfile>();
  const [challenge, setChallenge] = useState('');
  const [uploadChallenge, setUploadChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [uploadAttempt, setUploadAttempt] = useState(0);
  const [pendingFile, setPendingFile] = useState<Blob>();
  const [savedPreview, setSavedPreview] = useState<Blob>();
  const [preview, setPreview] = useState('');
  const [upload, setUpload] = useState<{ id: string; name: string }>();
  const [removal, setRemoval] = useState(false);
  const [busy, setBusy] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [availability, setAvailability] = useState<Lookup['status'] | 'checking' | 'unknown'>();
  const initialToken = useRef<string | null>(null);
  const query = normalizeName(name);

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
          cache: 'no-store', signal: controller.signal,
        });
        const result = await responseData<Pick<Lookup, 'status'>>(response);
        if (!controller.signal.aborted) setAvailability(result.status);
      } catch {
        if (!controller.signal.aborted) setAvailability('unknown');
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [editing, query, link]);

  useEffect(() => {
    if (!editing) {
      setName(firstName(new URLSearchParams(location.search)));
      setLoaded(true);
      return;
    }
    const id = location.pathname.split('/')[2] ?? '';
    const editToken = initialToken.current ?? (initialToken.current = getEditToken(id));
    if (!ID_PATTERN.test(id) || !editToken) {
      setError('Open the private edit link you saved when you created this search.');
      setLoaded(true);
      return;
    }
    setToken(editToken);
    fetch('/api/edit/' + id, { cache: 'no-store', headers: { 'x-googule-edit-token': editToken } })
      .then(responseData<EditProfile>)
      .then((data) => {
        setEdit(data);
        setName(data.name);
        setProfile(data.profile);
        setAlternates(data.aliases?.join('\n') ?? '');
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoaded(true));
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
  }

  function setPanel(key: keyof Panel, value: string) {
    setProfile((current) => ({ ...current, panel: { ...(current.panel ?? emptyPanel), [key]: value } }));
  }

  async function choosePhoto(file?: File) {
    setUpload(undefined);
    setUploadChallenge('');
    setUploadAttempt((value) => value + 1);
    setPendingFile(undefined);
    setError('');
    if (!file) return;
    setProcessing(true);
    try { setPendingFile(await webp(file)); setRemoval(false); }
    catch (err) { setError((err as Error).message); }
    finally { setProcessing(false); }
  }

  async function uploadPhoto() {
    if (!pendingFile) return;
    if (!query) { setError('Enter a search phrase before uploading a photo.'); return; }
    setBusy(true);
    setError('');
    try {
      const grant = await write<{ id: string; url: string; headers: Record<string, string> }>('/api/upload-url', {
        type: 'image/webp', size: pendingFile.size,
        ...(edit ? { id: edit.id } : { name, challenge: uploadChallenge }),
      }, 'POST', token);
      const response = await fetch(grant.url, { method: 'PUT', body: pendingFile, headers: grant.headers, referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('Photo upload failed. Request a fresh upload and retry.');
      setUpload({ id: grant.id, name: query });
      setMessage('Photo uploaded. Save your search to submit it for review.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadChallenge('');
      setUploadAttempt((value) => value + 1);
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    if (pendingFile && upload?.name !== query) { setError('Upload the selected photo, or clear it before saving.'); return; }
    setBusy(true);
    setError('');
    setMessage('');
    const attachment = upload?.name === query ? upload.id : undefined;
    const aliases = alternates.split('\n').map(normalizeName).filter(Boolean);
    try {
      if (edit) {
        const updated = await write<Pick<EditProfile, 'revision' | 'photo'>>('/api/profile/' + edit.id, {
          profile, aliases, revision: edit.revision, uploadId: attachment, removePhoto: removal,
        }, 'PUT', token);
        setEdit({ ...edit, ...updated, photo: updated.photo, profile });
        if (attachment) setSavedPreview(pendingFile);
        else if (removal) setSavedPreview(undefined);
        setUpload(undefined);
        setPendingFile(undefined);
        setRemoval(false);
        setMessage('Changes saved.');
      } else {
        const created = await write<{ editLink: string }>('/api/profile', { name, aliases, profile, uploadId: attachment, challenge });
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

  const allowForm = loaded && (!editing || edit);
  const photo = removal ? undefined : preview || (edit?.photo === 'approved' ? '/api/photo' + searchPath(name).slice(7) : undefined);

  const title = link ? 'Search published' : editing ? 'Edit search' : 'Create a search';
  const taken = availability === 'published' || availability === 'unavailable';
  const canSave = !!query && !busy && !processing && !taken && !link && (editing || !!challenge);
  const publicUrl = profilePath(name);
  const keywords = phraseKey(query);
  const availabilityText = {
    checking: 'Checking availability…',
    missing: 'Available',
    published: 'Already taken. Try another phrase.',
    unavailable: 'Unavailable. Try another phrase.',
    unknown: 'Availability will be checked when you publish.',
  };

  return <div className="dashboard">
    <header className="dashboard-header">
      <div className="dashboard-bar">
        <Brand />
        <h1>{title}</h1>
        {allowForm && !link && <>
          <nav aria-label="Editor sections">
            <a href="#profile">Phrase</a>
            <a href="#results">Results</a>
            <a href="#panel">Panel</a>
            <a href="#photo">Photo</a>
            <a href="#preview"><Eye size={16} /> Preview</a>
          </nav>
          <Button type="submit" form="profile-editor" disabled={!canSave}>
            {busy ? 'Working…' : editing ? 'Save changes' : 'Publish'}
          </Button>
        </>}
      </div>
    </header>
    <main className="dashboard-main">
      {!loaded && <p role="status" className="text-sm text-muted-foreground">Loading editor…</p>}
      {link ? <Card className="published-search">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Check size={18} /> {name}</CardTitle>
          <CardDescription>Share the search page or let someone search for the topic on Googule.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <a className={buttonVariants()} href={publicUrl}>Open search page</a>
            <Button type="button" variant="outline" onClick={async () => setMessage(await copyText(location.origin + publicUrl))}>Copy search link</Button>
          </div>
          <Label htmlFor="private-link">Private edit link</Label>
          <p className="text-sm text-muted-foreground">Save this link somewhere private. Anyone with it can change your results.</p>
          <Input id="private-link" value={link} readOnly onFocus={(event) => event.currentTarget.select()} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={async () => setMessage(await copyText(link))}>Copy edit link</Button>
            <a className={buttonVariants({ variant: 'ghost' })} href={link}>Edit search</a>
          </div>
          <p role="status" className="text-sm text-muted-foreground">{message}</p>
        </CardContent>
      </Card> : allowForm && <div className="editor-workspace">
        <form id="profile-editor" onSubmit={save} className="grid gap-4">
          <fieldset disabled={busy} className="grid gap-4">
            <Card id="profile">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Search size={18} />Search phrase</CardTitle>
                <CardDescription>Start with a question, claim or name. Googule also matches common variations.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2">
                <Input id="profile-name" aria-label="Search phrase" aria-describedby="availability" aria-invalid={taken}
                  placeholder="Is a hot dog a sandwich?" required pattern=".*[\p{L}\p{N}].*" readOnly={editing}
                  maxLength={MAX_NAME_LENGTH} value={name} onChange={(event) => { setName(event.target.value); setError(''); }} />
                <p id="availability" role="status" className={taken ? 'text-destructive' : 'text-muted-foreground'}>
                  {editing ? 'This is your published search.' : availability && availabilityText[availability]}
                </p>
                {(!editing || edit?.matchName) && keywords && keywords !== query && <p className="text-sm text-muted-foreground">
                  Also matches <strong>“{keywords}”</strong>
                </p>}
                <details className="alternate-phrases">
                  <summary>Other ways to ask</summary>
                  <Label htmlFor="alternates">Add up to {MAX_ALIASES} alternate phrases, one per line.</Label>
                  <Textarea id="alternates" placeholder={'Is a frankfurter a sandwich?\nDo sausages in buns count as sandwiches?'}
                    value={alternates} onChange={event => setAlternates(event.target.value)} />
                </details>
              </CardContent>
            </Card>
            <Card id="results">
              <CardHeader>
                <CardTitle>Results</CardTitle>
                <CardDescription>Put your strongest result first.</CardDescription>
                <CardAction><Badge variant="secondary">{profile.results.length} / {MAX_RESULTS}</Badge></CardAction>
              </CardHeader>
              <CardContent className="grid gap-4">
                {profile.results.map((result, index) => <div className="result-editor grid gap-3" key={index}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">Result {index + 1}</p>
                    {profile.results.length > 1 && <div className="flex gap-1">
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Move result up"
                        disabled={index === 0} onClick={() => moveResult(index, -1)}><ArrowUp /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Move result down"
                        disabled={index === profile.results.length - 1} onClick={() => moveResult(index, 1)}><ArrowDown /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove result" onClick={() => setProfile({
                        ...profile, results: profile.results.filter((_, position) => position !== index),
                      })}><Trash2 /></Button>
                    </div>}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor={'title-' + index}>Title</Label>
                    <Input id={'title-' + index} required maxLength={100} placeholder="The case for calling a hot dog a sandwich" value={result.title} onChange={(event) => setResult(index, 'title', event.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor={'url-' + index}>Display URL</Label>
                    <Input id={'url-' + index} required maxLength={180} placeholder="digest.example/profile" value={result.displayUrl}
                      onChange={(event) => setResult(index, 'displayUrl', event.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor={'snippet-' + index}>Snippet</Label>
                    <Textarea id={'snippet-' + index} required maxLength={320} placeholder="Explain your argument in a sentence or two." value={result.snippet} onChange={(event) => setResult(index, 'snippet', event.target.value)} />
                  </div>
                  <div className="result-options">
                    <div className="grid gap-2">
                      <Label htmlFor={'date-' + index}>Date (optional)</Label>
                      <Input id={'date-' + index} type="date" value={result.date ?? ''} onChange={(event) => setResult(index, 'date', event.target.value)} />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor={'category-' + index}>Search category</Label>
                      <select className="result-category-control" id={'category-' + index} value={result.category ?? ''}
                        onChange={(event) => setResult(index, 'category', event.target.value)}>
                        <option value="">General result</option>
                        {Object.entries(RESULT_CATEGORIES).map(([category, label]) => <option key={category} value={category}>{label}</option>)}
                      </select>
                    </div>
                  </div>
                </div>)}
                <Button type="button" variant="outline" disabled={profile.results.length >= MAX_RESULTS}
                  onClick={() => setProfile({ ...profile, results: [...profile.results, { ...emptyResult }] })}><Plus size={16} />Add a result</Button>
              </CardContent>
            </Card>
            <Card id="panel">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><PanelRight className="size-4" />Knowledge panel</CardTitle>
                <CardDescription>Optional summary shown beside the results.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                <Label>
                  <Checkbox checked={!!profile.panel} onCheckedChange={(checked) => setProfile({
                    ...profile, panel: checked ? { ...emptyPanel } : undefined,
                  })} />
                  Show a knowledge panel
                </Label>
                {profile.panel && <>
                  <div className="grid gap-2">
                    <Label htmlFor="panel-title">Panel title</Label>
                    <Input id="panel-title" required maxLength={100} value={profile.panel.title} onChange={(event) => setPanel('title', event.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="panel-subtitle">Subtitle (optional)</Label>
                    <Input id="panel-subtitle" maxLength={100} value={profile.panel.subtitle ?? ''} onChange={(event) => setPanel('subtitle', event.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="panel-description">Description</Label>
                    <Textarea id="panel-description" required maxLength={600} value={profile.panel.description} onChange={(event) => setPanel('description', event.target.value)} />
                  </div>
                </>}
              </CardContent>
            </Card>
            <Card id="photo">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><ImageIcon className="size-4" />Profile photo</CardTitle>
                <CardDescription>Photos are reviewed before they appear on your search page.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                {edit?.photo && !removal && <p className="text-sm text-muted-foreground">Current photo {edit.photo === 'pending' ? 'awaits review.' : 'is approved.'} <Button type="button"
                  variant="link" className="h-auto px-0" disabled={processing} onClick={() => { setRemoval(true); setPendingFile(undefined); setUpload(undefined); }}>Remove photo</Button></p>}
                <div className="grid gap-2">
                  <Label htmlFor="profile-photo">Choose a photo (optional)</Label>
                  <Input id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={processing}
                    onChange={(event) => { void choosePhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} />
                </div>
                {processing && <p role="status" className="text-sm text-muted-foreground">Resizing photo…</p>}
                {pendingFile && upload?.name !== query && <>
                  {!editing && <Challenge key={uploadAttempt} action="upload" onToken={setUploadChallenge} />}
                  <Button type="button" variant="outline" onClick={uploadPhoto} disabled={!editing && !uploadChallenge}>Upload photo</Button>
                </>}
                {pendingFile && <Button type="button" variant="ghost" onClick={() => { setPendingFile(undefined); setUpload(undefined); setUploadChallenge(''); setMessage(''); }}>Clear selected photo</Button>}
              </CardContent>
            </Card>
            {!editing && <Challenge key={attempt} action="create" onToken={setChallenge} />}
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={!canSave}>{editing ? 'Save changes' : 'Publish search'}</Button>
              {editing && <a className={buttonVariants({ variant: 'outline' })} href={publicUrl}>View search</a>}
              <p role="status" className="text-sm text-muted-foreground">{message}</p>
            </div>
          </fieldset>
        </form>
        <Card id="preview" aria-label="Live preview">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Eye size={18} />Live preview</CardTitle>
            <CardAction><a href="#profile" className="preview-return">Back to editor</a></CardAction>
          </CardHeader>
          <CardContent className="preview-page">
            <div className="preview-query"><Search size={18} />{name || 'Your search phrase'}</div>
            <KnowledgePanel panel={profile.panel} photo={photo} photoLabel="Local profile photo preview" />
            <ResultCards query={query} results={profile.results.slice(0, PAGE_SIZE).map((result) => ({
              ...result, title: result.title || 'Your result title', displayUrl: result.displayUrl || 'digest.example',
              snippet: result.snippet || 'Your result snippet will appear here.',
            }))} />
          </CardContent>
        </Card>
      </div>}
      {!allowForm && error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </main>
  </div>;
}

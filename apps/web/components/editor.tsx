'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { firstName, ID_PATTERN, MAX_NAME_LENGTH, MAX_RESULTS, PAGE_SIZE, RESULT_CATEGORIES, normalizeName, profilePath, searchPath, type EditProfile, type Lookup, type Panel, type Profile, type Result } from '../../../packages/shared/profile';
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
import { ArrowDown, ArrowUp, ArrowLeft, ChevronRight, List, Bot, Sparkles, PenLine, Trophy, UserRound, Check, Eye, ImageIcon, PanelRight, Plus, Search, Trash2 } from 'lucide-react';
import { AgentGuide } from './agent-publisher';
import { ProfileAssistant } from './profile-assistant';
import { spoonRace } from '../../../packages/shared/profile-draft';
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
  const [mode, setMode] = useState<'agent' | 'ai' | 'manual'>(editing ? 'manual' : 'agent');
  const manual = mode === 'manual';
  const [name, setName] = useState('');
  const [profile, setProfile] = useState<Profile>({ results: [{ ...emptyResult }] });
  const [loaded, setLoaded] = useState(false);
  const [token, setToken] = useState('');
  const [edit, setEdit] = useState<EditProfile>();
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [pendingFile, setPendingFile] = useState<Blob>();
  const [savedPreview, setSavedPreview] = useState<Blob>();
  const [preview, setPreview] = useState('');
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
      setError('Open the private edit link you saved when you created this profile.');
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

  function setPanel<K extends keyof Panel>(key: K, value: Panel[K]) {
    setProfile((current) => ({ ...current, panel: { ...(current.panel ?? emptyPanel), [key]: value } }));
  }

  async function choosePhoto(file?: File) {
    setPendingFile(undefined);
    setError('');
    if (!file) return;
    setProcessing(true);
    try { setPendingFile(await webp(file)); setRemoval(false); }
    catch (err) { setError((err as Error).message); }
    finally { setProcessing(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || !manual) return;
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
          profile, revision: edit.revision, photoBase64, removePhoto: removal,
        }, 'PUT', token);
        setEdit({ ...edit, ...updated, photo: updated.photo, profile });
        if (photoBase64) setSavedPreview(pendingFile);
        else if (removal) setSavedPreview(undefined);
        setPendingFile(undefined);
        setRemoval(false);
        setMessage(photoBase64 ? 'Changes saved. Photo pending review.' : 'Changes saved.');
      } else {
        const created = await write<{ editLink: string }>('/api/profile', { name, profile, photoBase64, challenge });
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

  const title = link ? 'Profile published' : editing ? 'Edit profile' : 'Create a profile';
  const taken = availability === 'published' || availability === 'unavailable';
  const canSave = !!query && !busy && !processing && !taken && !link && (editing || !!challenge);
  const publicUrl = profilePath(name);
  const availabilityText = {
    checking: 'Checking availability…',
    missing: 'Available',
    published: 'Already taken. Try a more specific name.',
    unavailable: 'Unavailable. Try a more specific name.',
    unknown: 'Availability will be checked when you publish.',
  };

  const methods = [
    { id: 'agent', label: 'External agent', icon: Bot },
    { id: 'ai', label: 'Googule AI', icon: Sparkles },
    { id: 'manual', label: 'Manual editor', icon: PenLine },
  ] as const;
  const sections = [
    { id: 'profile', label: 'Profile details', icon: UserRound },
    { id: 'results', label: 'Search results', icon: List },
    { id: 'panel', label: 'Knowledge panel', icon: PanelRight },
    { id: 'photo', label: 'Profile photo', icon: ImageIcon },
    { id: 'preview', label: 'Live preview', icon: Eye },
  ];
  const [section, setSection] = useState(editing ? 'profile' : 'assistant');
  useEffect(() => {
    if (!loaded || link || !manual) return;
    function track() {
      const cards = document.querySelectorAll<HTMLElement>('#profile-editor fieldset > [id]');
      const visible = Array.from(cards).filter(card => card.getBoundingClientRect().top < 195);
      setSection((visible.at(-1) ?? cards[0])?.id ?? 'profile');
    }
    track();
    window.addEventListener('scroll', track, { passive: true });
    return () => window.removeEventListener('scroll', track);
  }, [loaded, link, edit, manual]);
  const populated = !!profile.panel || profile.results.some(result => result.title || result.snippet);
  return <div className={'dashboard' + (allowForm && !link ? ' editing-profile' : '')}>
    <header className="dashboard-header">
      <div className="dashboard-bar">
        <Brand />
        <div className="dashboard-crumb"><span>Profiles</span><ChevronRight size={15}/>{title}</div>
        {allowForm && !link && manual && <>
          <a className="mobile-preview" href="#preview" aria-label="Preview profile"><Eye size={18}/></a>
          <Button type="submit" form="profile-editor" disabled={!canSave}>
            {busy ? 'Working…' : editing ? 'Save changes' : 'Publish'}
          </Button>
        </>}
      </div>
    </header>
    {allowForm && !link && <nav className="dashboard-nav" aria-label="Editor sections">
      <a className="back-search" href="/"><ArrowLeft size={16}/>Back to search</a>
      {!editing && <><h2>Create profile</h2>
        {methods.map(({ id, label, icon: Icon }) =>
          <button type="button" key={id} aria-pressed={mode === id} onClick={() => { setMode(id); window.scrollTo(0, 0); }}>
            <Icon size={16}/>{label}
          </button>)}
      </>}
      {manual && <><h2>Editor</h2>
      {sections.map(({id, label, icon: Icon}) =>
        <a key={id} href={'#' + id} aria-current={section === id ? 'location' : undefined}>
          <Icon size={16}/>{label}
          {id === 'results' && <span>{profile.results.filter(result => result.title).length}</span>}
        </a>)}
      </>}
    </nav>}
    <main className="dashboard-main">
      {allowForm && !link && <div className="workspace-head">
        <h1>{title}</h1>
        <p>{editing ? 'Update your public search results and profile details.' : manual ? 'Build the results people see when they search for you.' : mode === 'agent' ? 'Use your own AI agent to create a searchable profile from your public work.' : 'Turn your portfolio or bio into an editable profile.'}</p>
      </div>}
      {!loaded && <p role="status" className="text-sm text-muted-foreground">Loading editor…</p>}
      {link ? <Card className="published-search">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Check size={18} /> {name}</CardTitle>
          <CardDescription>Share the search page or let someone search for the topic on Googule.</CardDescription>
          {pendingFile && <p role="status">Photo uploaded and pending review.</p>}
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
            <a className={buttonVariants({ variant: 'ghost' })} href={link}>Edit profile</a>
          </div>
          <p role="status" className="text-sm text-muted-foreground">{message}</p>
        </CardContent>
      </Card> : allowForm && <>
        {!editing && !manual && <div className="setup-workspace">
          <ProfileAssistant agent={mode === 'agent'} name={name} populated={populated} onApply={({name, results, panel}) => {
            setName(name);
            setProfile({ results, panel });
            setError('');
            setMode('manual');
            window.scrollTo(0, 0);
          }} />
          {mode === 'agent' && <AgentGuide />}
        </div>}
        {manual && <div className="editor-workspace">
        <form id="profile-editor" onSubmit={save} className="grid gap-4">
          <fieldset disabled={busy} className="grid gap-4">
            <Card id="profile">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Search size={18} />Name or topic</CardTitle>
                <CardDescription>Googule also matches common questions, typos and reordered names.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2">
                <Input id="profile-name" aria-label="Name or topic" aria-describedby="availability" aria-invalid={taken}
                  placeholder="e.g. Nova Rook" required pattern=".*[\p{L}\p{N}].*" readOnly={editing}
                  maxLength={MAX_NAME_LENGTH} value={name} onChange={(event) => { setName(event.target.value); setError(''); }} />
                <p id="availability" role="status" className={taken ? 'text-destructive' : 'text-muted-foreground'}>
                  {editing ? 'This is your published profile name.' : availability && availabilityText[availability]}
                </p>
              </CardContent>
            </Card>
            <Card id="results">
              <CardHeader>
                <CardTitle>Search results</CardTitle>
                <CardDescription>Put your strongest result first. Include the role, location or project people know you for.</CardDescription>
                <CardAction><Badge variant="secondary">{profile.results.filter(result => result.title).length} / {MAX_RESULTS}</Badge></CardAction>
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
                    <Input id={'title-' + index} required maxLength={100} placeholder="Nova Rook | Cloud cartographer" value={result.title} onChange={(event) => setResult(index, 'title', event.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor={'url-' + index}>Display URL</Label>
                    <Input id={'url-' + index} required maxLength={180} placeholder="digest.example/profile" value={result.displayUrl}
                      onChange={(event) => setResult(index, 'displayUrl', event.target.value)} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor={'snippet-' + index}>Snippet</Label>
                    <Textarea id={'snippet-' + index} required maxLength={320} placeholder="Describe the person or topic. Include details people might search for." value={result.snippet} onChange={(event) => setResult(index, 'snippet', event.target.value)} />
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
                {!profile.results.some(result => result.displayUrl === 'playground.example/just-for-fun') &&
                  <Button type="button" variant="ghost" disabled={profile.results.length >= MAX_RESULTS}
                    onClick={() => setProfile({...profile, results: [...profile.results, spoonRace(name)]})}>
                    <Trophy size={16} />Add a spoon race win
                  </Button>}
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
                    ...profile, panel: checked ? { ...emptyPanel, title: name.trim() } : undefined,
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
                  {profile.panel.facts?.map((fact, index, facts) => (
                    <div className="grid gap-2" key={index}>
                      <div className="flex items-center justify-between">
                        <Label htmlFor={'fact-label-' + index}>Fact {index + 1}</Label>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={'Remove fact ' + (index + 1)}
                          onClick={() => setPanel('facts', facts.filter((_, i) => i !== index))}><Trash2 /></Button>
                      </div>
                      <Input id={'fact-label-' + index} required placeholder="Current project" maxLength={60}
                        value={fact.label} onChange={event => setPanel('facts', facts.map((item, i) =>
                          i === index ? { ...item, label: event.target.value } : item))} />
                      <Input aria-label={'Fact ' + (index + 1) + ' value'} required placeholder="The Atlas of Passing Clouds"
                        maxLength={180} value={fact.value} onChange={event => setPanel('facts', facts.map((item, i) =>
                          i === index ? { ...item, value: event.target.value } : item))} />
                    </div>
                  ))}
                  <Button type="button" variant="outline" disabled={(profile.panel.facts?.length ?? 0) >= 10}
                    onClick={() => setPanel('facts', [...(profile.panel?.facts ?? []), { label: '', value: '' }])}>
                    <Plus size={16} />Add a fact
                  </Button>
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
                  variant="link" className="h-auto px-0" disabled={processing} onClick={() => { setRemoval(true); setPendingFile(undefined); }}>Remove photo</Button></p>}
                <div className="grid gap-2">
                  <Label htmlFor="profile-photo">Choose a photo (optional)</Label>
                  <Input id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={processing}
                    onChange={(event) => { void choosePhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} />
                </div>
                {processing && <p role="status" className="text-sm text-muted-foreground">Resizing photo…</p>}
                {pendingFile && <div className="photo-ready">
                  {preview && <img src={preview} alt="Selected profile photo" width={52} height={52}/>}
                  <p role="status">Ready to upload when you {editing ? 'save' : 'publish'}.</p>
                  <Button type="button" variant="outline" onClick={() => { setPendingFile(undefined); setMessage(''); }}>Clear</Button>
                </div>}
              </CardContent>
            </Card>
            {!editing && <Challenge key={attempt} action="create" onToken={setChallenge} />}
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={!canSave}>{editing ? 'Save changes' : 'Publish profile'}</Button>
              {editing && <a className={buttonVariants({ variant: 'outline' })} href={publicUrl}>View search</a>}
              <p role="status" className="text-sm text-muted-foreground">{message}</p>
            </div>
          </fieldset>
        </form>
        <Card id="preview" aria-label="Live preview">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Eye size={18} />Search preview</CardTitle>
            <CardAction><span className="live-status">Live</span><a href="#profile" className="preview-return">Back to editor</a></CardAction>
          </CardHeader>
          <CardContent className="preview-page">
            <div className="preview-query"><Search size={18} />{name || 'Your name or topic'}</div>
            {!populated && !photo ? <div className="empty-preview">
              <div className="preview-lines" aria-hidden="true"><i/><i/><i/><i/><i/></div>
              <strong>See your results as you write</strong>
              <p>Apply a draft or add a result to preview your profile here.</p>
            </div> : <>
            <KnowledgePanel panel={profile.panel} photo={photo} photoLabel="Local profile photo preview" />
            <ResultCards query={query} results={profile.results.slice(0, PAGE_SIZE).map((result) => ({
              ...result, title: result.title || 'Your result title', displayUrl: result.displayUrl || 'digest.example',
              snippet: result.snippet || 'Your result snippet will appear here.',
            }))} />
            </>}
          </CardContent>
        </Card>
      </div>}
      </>}
      {!allowForm && error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </main>
  </div>;
}

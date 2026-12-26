'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { firstName, ID_PATTERN, MAX_NAME_LENGTH, MAX_RESULTS, RESULT_CATEGORIES, searchPath, type EditProfile, type Panel, type Profile, type Result } from '../../../packages/shared/profile';
import { copyText, responseData, write } from './api';
import { Challenge } from './challenge';
import { KnowledgePanel, ResultCards } from './results';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { ImageIcon, LayoutDashboard, PanelRight, Search, UserRound } from 'lucide-react';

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
  const [name, setName] = useState('');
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
  const initialToken = useRef<string | null>(null);

  useEffect(() => {
    if (!editing) {
      setName(firstName(new URLSearchParams(location.search)));
      setLoaded(true);
      return;
    }
    const id = location.pathname.split('/')[2] ?? '';
    const editToken = initialToken.current ?? (initialToken.current = getEditToken(id));
    if (!ID_PATTERN.test(id) || !editToken) {
      setError('Open the private edit link saved when you created the profile.');
      setLoaded(true);
      return;
    }
    setToken(editToken);
    fetch('/api/edit/' + id, { cache: 'no-store', headers: { 'x-googule-edit-token': editToken } })
      .then(responseData<EditProfile>)
      .then((data) => { setEdit(data); setName(data.name); setProfile(data.profile); })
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
    if (!name.trim()) { setError('Enter a name before uploading a photo.'); return; }
    setBusy(true);
    setError('');
    try {
      const grant = await write<{ id: string; url: string; headers: Record<string, string> }>('/api/upload-url', {
        type: 'image/webp', size: pendingFile.size,
        ...(edit ? { id: edit.id } : { name, challenge: uploadChallenge }),
      }, 'POST', token);
      const response = await fetch(grant.url, { method: 'PUT', body: pendingFile, headers: grant.headers, referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('Photo upload failed. Request a fresh upload and retry.');
      setUpload({ id: grant.id, name });
      setMessage('Photo uploaded. Save the profile to submit it for review.');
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
    if (pendingFile && upload?.name !== name) { setError('Upload the selected photo, or clear it before saving.'); return; }
    setBusy(true);
    setError('');
    setMessage('');
    const attachment = upload?.name === name ? upload.id : undefined;
    try {
      if (edit) {
        const updated = await write<Pick<EditProfile, 'revision' | 'photo'>>('/api/profile/' + edit.id, {
          profile, revision: edit.revision, uploadId: attachment, removePhoto: removal,
        }, 'PUT', token);
        setEdit({ ...edit, ...updated, photo: updated.photo, profile });
        if (attachment) setSavedPreview(pendingFile);
        else if (removal) setSavedPreview(undefined);
        setUpload(undefined);
        setPendingFile(undefined);
        setPreview('');
        setRemoval(false);
        setMessage('Changes saved.');
      } else {
        const created = await write<{ editLink: string }>('/api/profile', { name, profile, uploadId: attachment, challenge });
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

  const title = link ? 'Your profile is ready' : editing ? 'Edit profile' : 'Create profile';

  return <div className="dashboard flex min-h-svh bg-background text-foreground">
    <aside className="hidden w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex">
      <div className="flex h-14 items-center gap-2 px-4">
        <LayoutDashboard className="size-4" />
        <a href="/" className="text-sm font-medium">Googule</a>
      </div>
      <Separator />
      <nav className="flex flex-1 flex-col gap-1 p-3" aria-label="Dashboard">
        <a className="rounded-lg bg-sidebar-accent px-3 py-2 text-sm" href="#profile">Profile</a>
        <a className="rounded-lg px-3 py-2 text-sm hover:bg-sidebar-accent" href="#results">Results</a>
        <a className="rounded-lg px-3 py-2 text-sm hover:bg-sidebar-accent" href="#panel">Knowledge panel</a>
        <a className="rounded-lg px-3 py-2 text-sm hover:bg-sidebar-accent" href="#photo">Photo</a>
        <a className="rounded-lg px-3 py-2 text-sm hover:bg-sidebar-accent" href="#preview">Preview</a>
      </nav>
      <div className="p-3">
        <a className={cn(buttonVariants({ variant: 'outline' }), 'w-full')} href={name ? searchPath(name) : '/'}>
          <Search className="size-4" />
          {name ? 'View search page' : 'Back to search'}
        </a>
      </div>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 items-center justify-between gap-3 border-b px-4 md:px-6">
        <div>
          <p className="text-xs text-muted-foreground">Profile dashboard</p>
          <h1 className="text-sm font-medium">{title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <a className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'md:hidden')} href="/">Search</a>
          {allowForm && !link && <Button type="submit" form="profile-editor" disabled={busy || (!editing && !challenge) || processing}>Save profile</Button>}
        </div>
      </header>
      <main className="flex-1 p-4 md:p-6">
        {!loaded && <p role="status" className="text-sm text-muted-foreground">Loading editor…</p>}
        {link ? <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle>Save this private edit link</CardTitle>
            <CardDescription>Anyone with the link can edit your profile. Keep it somewhere private.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Input aria-label="Private edit link" value={link} readOnly onFocus={(event) => event.currentTarget.select()} />
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={async () => setMessage(await copyText(link))}>Copy edit link</Button>
              <a className={buttonVariants({ variant: 'outline' })} href={searchPath(name)}>Open search page</a>
            </div>
            <p role="status" className="text-sm text-muted-foreground">{message}</p>
          </CardContent>
        </Card> : allowForm && <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)]">
          <form id="profile-editor" onSubmit={save} className="grid gap-4">
            <fieldset disabled={busy} className="grid gap-4">
              <Card id="profile">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><UserRound className="size-4" />Profile</CardTitle>
                  <CardDescription>The name people will search for.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2">
                  <Label htmlFor="profile-name">Name</Label>
                  <Input id="profile-name" required readOnly={editing} maxLength={MAX_NAME_LENGTH} value={name} onChange={(event) => setName(event.target.value)} />
                </CardContent>
              </Card>
              <Card id="results">
                <CardHeader>
                  <CardTitle>Results</CardTitle>
                  <CardDescription>Add the search results that should appear for this name.</CardDescription>
                  <CardAction><Badge variant="secondary">{profile.results.length} / {MAX_RESULTS}</Badge></CardAction>
                </CardHeader>
                <CardContent className="grid gap-4">
                  {profile.results.map((result, index) => <div className="grid gap-3 rounded-lg border p-3" key={index}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">Result {index + 1}</p>
                      {profile.results.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setProfile({
                        ...profile, results: profile.results.filter((_, position) => position !== index),
                      })}>Remove</Button>}
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor={'title-' + index}>Title</Label>
                      <Input id={'title-' + index} required maxLength={100} value={result.title} onChange={(event) => setResult(index, 'title', event.target.value)} />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor={'url-' + index}>Display URL</Label>
                      <Input id={'url-' + index} required maxLength={180} placeholder="digest.example/profile" value={result.displayUrl}
                        onChange={(event) => setResult(index, 'displayUrl', event.target.value)} />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor={'snippet-' + index}>Snippet</Label>
                      <Textarea id={'snippet-' + index} required maxLength={320} value={result.snippet} onChange={(event) => setResult(index, 'snippet', event.target.value)} />
                    </div>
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
                  </div>)}
                  <Button type="button" variant="outline" disabled={profile.results.length >= MAX_RESULTS}
                    onClick={() => setProfile({ ...profile, results: [...profile.results, { ...emptyResult }] })}>Add a result</Button>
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
                    variant="link" className="h-auto px-0" onClick={() => { setRemoval(true); setPendingFile(undefined); setUpload(undefined); }}>Remove photo</Button></p>}
                  <div className="grid gap-2">
                    <Label htmlFor="profile-photo">Choose a photo (optional)</Label>
                    <Input id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={processing}
                      onChange={(event) => { void choosePhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} />
                  </div>
                  {processing && <p role="status" className="text-sm text-muted-foreground">Resizing photo…</p>}
                  {pendingFile && upload?.name !== name && <>
                    {!editing && <Challenge key={uploadAttempt} action="upload" onToken={setUploadChallenge} />}
                    <Button type="button" variant="outline" onClick={uploadPhoto} disabled={!editing && !uploadChallenge}>Upload photo</Button>
                  </>}
                  {pendingFile && <Button type="button" variant="ghost" onClick={() => { setPendingFile(undefined); setUpload(undefined); setUploadChallenge(''); setMessage(''); }}>Clear selected photo</Button>}
                </CardContent>
              </Card>
              {!editing && <Challenge key={attempt} action="create" onToken={setChallenge} />}
              {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
              <div className="flex items-center gap-3">
                <Button type="submit" disabled={(!editing && !challenge) || processing}>Save profile</Button>
                <p role="status" className="text-sm text-muted-foreground">{message}</p>
              </div>
            </fieldset>
          </form>
          <Card id="preview" className="h-fit lg:sticky lg:top-6" aria-label="Live preview">
            <CardHeader>
              <CardTitle>Live preview</CardTitle>
              <CardDescription>{name || 'Your name'}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <KnowledgePanel panel={profile.panel} photo={photo} photoLabel="Local profile photo preview" />
              <ResultCards results={profile.results.slice(0, 10).map((result) => ({
                ...result, title: result.title || 'Your result title', displayUrl: result.displayUrl || 'digest.example/profile',
                snippet: result.snippet || 'Your result snippet will appear here.',
              }))} />
            </CardContent>
          </Card>
        </div>}
        {!allowForm && error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      </main>
    </div>
  </div>;
}

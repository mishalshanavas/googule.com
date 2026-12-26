'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { firstName, ID_PATTERN, MAX_NAME_LENGTH, MAX_RESULTS, searchPath, type EditProfile, type Panel, type Profile, type Result } from '../../../packages/shared/profile';
import { AppsButton, Brand, Rail } from './brand';
import { copyText, responseData, write } from './api';
import { Challenge } from './challenge';
import { KnowledgePanel, ResultCards } from './results';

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

  return <>
    <Rail />
    <header className="search-header editor-header">
      <Brand />
      <a className="text-button header-link" href={name ? searchPath(name) : '/'}>{name ? 'View search page' : 'Back to search'}</a>
      <div className="search-header-actions">
        <AppsButton />
        <a className="signin" href="/create">Create</a>
      </div>
    </header>
    <main className="editor-main">
      <h1>{link ? 'Your profile is ready' : editing ? 'Edit your profile' : 'Create a profile'}</h1>
      {!loaded && <p role="status">Loading editor…</p>}
      {link ? <section className="save-link">
        <h2>Save this private edit link</h2>
        <p>Anyone with the link can edit your profile. Keep it somewhere private.</p>
        <input aria-label="Private edit link" value={link} readOnly onFocus={(event) => event.currentTarget.select()} />
        <div className="actions"><button className="primary" onClick={async () => setMessage(await copyText(link))}>Copy edit link</button>
          <a className="secondary" href={searchPath(name)}>Open search page</a></div>
        <p role="status">{message}</p>
      </section> : allowForm && <div className="editor-grid">
        <form onSubmit={save} className="editor-form">
          <fieldset disabled={busy}>
            <label>Name<input required readOnly={editing} maxLength={MAX_NAME_LENGTH} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <div className="section-heading"><h2>Results</h2><span>{profile.results.length} / {MAX_RESULTS}</span></div>
            {profile.results.map((result, index) => <fieldset className="result-fields" key={index}>
              <legend>Result {index + 1}</legend>
              <label>Title<input required maxLength={100} value={result.title} onChange={(event) => setResult(index, 'title', event.target.value)} /></label>
              <label>Display URL<input required maxLength={180} placeholder="digest.example/profile" value={result.displayUrl}
                onChange={(event) => setResult(index, 'displayUrl', event.target.value)} /></label>
              <label>Snippet<textarea required maxLength={320} value={result.snippet} onChange={(event) => setResult(index, 'snippet', event.target.value)} /></label>
              <label>Date (optional)<input type="date" value={result.date ?? ''} onChange={(event) => setResult(index, 'date', event.target.value)} /></label>
              {profile.results.length > 1 && <button type="button" className="text-button" onClick={() => setProfile({
                ...profile, results: profile.results.filter((_, position) => position !== index),
              })}>Remove result {index + 1}</button>}
            </fieldset>)}
            <button type="button" className="secondary" disabled={profile.results.length >= MAX_RESULTS}
              onClick={() => setProfile({ ...profile, results: [...profile.results, { ...emptyResult }] })}>Add a result</button>
            <h2>Knowledge panel</h2>
            <label className="checkbox"><input type="checkbox" checked={!!profile.panel} onChange={(event) => setProfile({
              ...profile, panel: event.target.checked ? { ...emptyPanel } : undefined,
            })} />Show a knowledge panel</label>
            {profile.panel && <>
              <label>Panel title<input required maxLength={100} value={profile.panel.title} onChange={(event) => setPanel('title', event.target.value)} /></label>
              <label>Subtitle (optional)<input maxLength={100} value={profile.panel.subtitle ?? ''} onChange={(event) => setPanel('subtitle', event.target.value)} /></label>
              <label>Description<textarea required maxLength={600} value={profile.panel.description} onChange={(event) => setPanel('description', event.target.value)} /></label>
            </>}
            <h2>Profile photo</h2>
            <p>Photos are reviewed before they appear on your search page.</p>
            {edit?.photo && !removal && <p>Current photo {edit.photo === 'pending' ? 'awaits review.' : 'is approved.'} <button type="button"
              className="text-button" onClick={() => { setRemoval(true); setPendingFile(undefined); setUpload(undefined); }}>Remove photo</button></p>}
            <label>Choose a photo (optional)<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={processing}
              onChange={(event) => { void choosePhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} /></label>
            {processing && <p role="status">Resizing photo…</p>}
            {pendingFile && upload?.name !== name && <>
              {!editing && <Challenge key={uploadAttempt} action="upload" onToken={setUploadChallenge} />}
              <button type="button" className="secondary" onClick={uploadPhoto} disabled={!editing && !uploadChallenge}>Upload photo</button>
            </>}
            {pendingFile && <button type="button" className="text-button" onClick={() => { setPendingFile(undefined); setUpload(undefined); setUploadChallenge(''); setMessage(''); }}>Clear selected photo</button>}
            {!editing && <Challenge key={attempt} action="create" onToken={setChallenge} />}
            {error && <p className="error" role="alert">{error}</p>}
            <div className="actions"><button className="primary" disabled={(!editing && !challenge) || processing}>Save profile</button></div>
            <p role="status">{message}</p>
          </fieldset>
        </form>
        <section className="editor-preview" aria-label="Live preview">
          <h2>Live preview</h2>
          <h3>{name || 'Your name'}</h3>
          <KnowledgePanel panel={profile.panel} photo={photo} photoLabel="Local profile photo preview" />
          <ResultCards results={profile.results.slice(0, 10).map((result) => ({
            ...result, title: result.title || 'Your result title', displayUrl: result.displayUrl || 'digest.example/profile',
            snippet: result.snippet || 'Your result snippet will appear here.',
          }))} />
        </section>
      </div>}
      {!allowForm && error && <p className="error" role="alert">{error}</p>}
    </main>
  </>;
}

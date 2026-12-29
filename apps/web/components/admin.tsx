'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, LogOut, MessagesSquare, RefreshCw, Search, Users } from 'lucide-react';
import type { AdminDebate, AdminPage, AdminProfile, ReviewAction } from '../../../packages/shared/admin';
import { profilePath, type Profile } from '../../../packages/shared/profile';
import { debatePath } from '../../../packages/shared/debate';
import { copyText, write } from './api';
import { Brand } from './brand';
import { Editor } from './editor';

type Change = { action: ReviewAction | 'share' | 'revoke' | 'delete'; row: AdminProfile } | { action: 'end'; row: AdminDebate };
const labels = { share: 'Create edit link', revoke: 'Revoke link', hide: 'Hide profile', restore: 'Restore profile',
  clear: 'Clear reports', delete: 'Delete profile', end: 'End debate' };
const descriptions = {
  delete: 'This permanently deletes the profile and its photos, releases its aliases, and disables all edit links. You cannot undo this.',
  share: 'Anyone with this link can edit this profile and replace photos for 7 days. Creating a link replaces the previous shared link. The owner’s link stays valid.',
  revoke: 'The shared link will stop working immediately. The owner’s original link will still work.',
  hide: 'The profile and its photos will be unavailable in search. You can restore it later.',
  restore: 'The profile will be visible again and its report count will reset.',
  clear: 'The report count will reset. Previous reporters can submit a new report.',
  end: 'This will close the debate and remove it from search. You cannot reopen it.',
};
const request = <T,>(key: string, body: object) => write<T>('/api/admin', body, 'POST', { adminKey: key });

export function Admin() {
  const [key, setKey] = useState('');
  const [profiles, setProfiles] = useState<AdminProfile[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [debates, setDebates] = useState<AdminDebate[]>([]);
  const [tab, setTab] = useState<'profiles' | 'debates'>('profiles');
  const [filter, setFilter] = useState('All');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState('');
  const [change, setChange] = useState<Change>();
  const [preview, setPreview] = useState<{ name: string; profile: Profile; hasPhotos: boolean }>();
  const [link, setLink] = useState<{ url: string; name: string; expires: number }>();
  const [copyStatus, setCopyStatus] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (change || preview || link) dialog.current?.showModal();
    else dialog.current?.close();
  }, [change, preview, link]);

  async function load(secret: string, section = tab, after?: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (section === 'profiles') {
        const rows = new Map((after ? profiles : []).map(row => [row.id, row]));
        let next = after;
        for (let page = 0; page < 10; page++) {
          const data: AdminPage = await request(secret, { action: section, cursor: next });
          data.profiles.forEach(row => rows.set(row.id, row));
          next = data.cursor;
          if (!next) break;
        }
        setCursor(next);
        setProfiles([...rows.values()].sort((a, b) => b.reports - a.reports || a.name.localeCompare(b.name)));
      } else {
        const data = await request<{ debates: AdminDebate[] }>(secret, { action: section });
        setDebates(data.debates.sort((a, b) => a.expiresAt - b.expiresAt));
      }
      if (tab !== section) setQuery('');
      setTab(section);
      setKey(secret);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function inspect({ id, revision, name }: AdminProfile) {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const data = await request<{ profile: Profile; hasPhotos: boolean }>(key, { action: 'inspect', id, revision });
      setPreview({ name, ...data });
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function confirm() {
    if (!change || busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      if (change.action === 'end') {
        await request(key, { action: 'end', id: change.row.id });
        setDebates(debates.filter(item => item.id !== change.row.id));
        setNotice('Debate ended.');
      } else if (change.action === 'delete') {
        const { id, revision } = change.row;
        const result = await request<{ photoCleanupFailed: boolean }>(key, { action: 'delete', id, revision });
        setProfiles(profiles.filter(row => row.id !== id));
        setNotice('Profile deleted.');
        if (result.photoCleanupFailed) setError('Some photos could not be removed from storage.');
      } else if (change.action === 'share' || change.action === 'revoke') {
        const { id, revision } = change.row;
        const { profile, editLink } = await request<{ profile: AdminProfile; editLink?: string }>(
          key, { action: change.action, id, revision });
        setProfiles(profiles.map(row => row.id === id ? profile : row));
        if (editLink && profile.sharedUntil) {
          setCopyStatus('');
          setLink({ url: editLink, name: profile.name, expires: profile.sharedUntil });
        } else setNotice('Shared link revoked.');
      } else {
        const { id, revision, reports, epoch } = change.row;
        const updated = await request<AdminProfile>(key, { action: change.action, id, revision, reports, epoch });
        setProfiles(profiles.map(row => row.id === id ? updated : row));
        setNotice(change.action === 'clear' ? 'Reports cleared.' : updated.hidden ? 'Profile hidden.' : 'Profile restored.');
      }
    } catch (err) { setError((err as Error).message); }
    finally { setChange(undefined); setBusy(false); }
  }

  if (editing) return <Editor editing admin={{ id: editing, key, back: () => { setEditing(''); void load(key); } }} />;
  const text = query.trim().toLowerCase();
  const visible = profiles.filter(row => [row.name, ...row.aliases].some(value => value.toLowerCase().includes(text)) &&
    (filter === 'All' || (filter === 'Reported' ? row.reports > 0 : filter === 'Hidden' ? row.hidden : filter === 'Restricted' ? row.blocked : !row.hidden && !row.blocked)));
  const topics = debates.filter(row => row.topic.toLowerCase().includes(text));
  const people = tab === 'profiles';
  return <main className="admin">
    <header><Brand/><span>Administration</span>
      {key && <button onClick={() => location.reload()}><LogOut/>Sign out</button>}
    </header>
    {!key ? <form method="post" onSubmit={event => {
      event.preventDefault();
      const input = event.currentTarget.elements.namedItem('key') as HTMLInputElement;
      void load(input.value.trim());
      input.value = '';
    }}>
      <h1>Admin sign in</h1>
      <label htmlFor="admin-key">Administrator password</label>
      <input type="password" id="admin-key" name="key" required autoComplete="off" autoCapitalize="none" />
      {error && <p role="alert">{error}</p>}
      <button className="primary-action" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form> : <div className="admin-layout">
      <nav aria-label="Administration">
        <button disabled={busy} aria-current={people ? 'page' : undefined} onClick={() => load(key, 'profiles')}><Users/>Profiles</button>
        <button disabled={busy} aria-current={!people ? 'page' : undefined} onClick={() => load(key, 'debates')}><MessagesSquare/>Debates</button>
      </nav>
      <section aria-busy={busy}>
        <h1>{people ? 'Profiles' : 'Active debates'}</h1>
        <div className="admin-tools">
          <label><Search/><input type="search" placeholder={people ? 'Find a name or keyword' : 'Find a topic'}
            aria-label={people ? 'Search profiles' : 'Search debates'} value={query} onChange={e => setQuery(e.target.value)}/></label>
          {people && <select aria-label="Profile status" value={filter} onChange={e => setFilter(e.target.value)}>
            {['All', 'Visible', 'Reported', 'Hidden', 'Restricted'].map(option => <option key={option}>{option}</option>)}
          </select>}
          <button disabled={busy} onClick={() => load(key)}><RefreshCw/>Refresh</button>
        </div>
        {error && <p role="alert">{error}</p>}
        <p role="status">{busy ? 'Updating…' : notice}</p>
        <div className="admin-list">
          {!busy && !(people ? visible : topics).length && <p className="empty">
            {people ? cursor ? 'No matches in the loaded profiles. Load more to continue searching.' :
              profiles.length ? 'No profiles match your filters.' : 'No profiles yet.' :
              debates.length ? 'No topics match your search.' : 'No active debates.'}
          </p>}
          {people ? visible.map(row => <article key={row.id}>
            <div><strong>{row.name}</strong>{!!row.aliases.length && <small>{row.aliases.join(', ')}</small>}</div>
            <span className="visibility" data-visible={!row.blocked && !row.hidden}>{row.blocked ? 'Restricted' : row.hidden ? 'Hidden' : 'Visible'}</span>
            <span className={row.reports ? 'reported' : ''}>{row.reports} {row.reports === 1 ? 'report' : 'reports'}</span>
            <div className="admin-actions">
              {(row.hidden || row.blocked) && <button disabled={busy} onClick={() => inspect(row)}>Review</button>}
              {!row.hidden && !row.blocked && <>
                <a href={profilePath(row.name)} target="_blank" rel="noreferrer">View <ExternalLink/></a>
                <button disabled={busy} onClick={() => setEditing(row.id)}>Edit</button>
                <button disabled={busy} onClick={() => setChange({ action: 'share', row })}>
                  {(row.sharedUntil ?? 0) > Date.now() ? 'Replace link' : 'Share edit link'}
                </button>
                {(row.sharedUntil ?? 0) > Date.now() &&
                  <button disabled={busy} onClick={() => setChange({ action: 'revoke', row })}>Revoke link</button>}
                {!!row.reports && <button disabled={busy} onClick={() => setChange({ action: 'clear', row })}>Clear reports</button>}
              </>}
              {!row.blocked && <button disabled={busy} onClick={() => setChange({ action: row.hidden ? 'restore' : 'hide', row })}>
                {row.hidden ? 'Restore' : 'Hide'}</button>}
              <button className="delete-action" disabled={busy} onClick={() => setChange({ action: 'delete', row })}>Delete</button>
            </div>
          </article>) : topics.map(row => <article key={row.id}>
            <div><strong>{row.topic}</strong><small>Ends {new Date(row.expiresAt).toLocaleString()}</small></div>
            <div className="admin-actions">
              <a href={debatePath(row.id)} target="_blank" rel="noreferrer">View <ExternalLink/></a>
              <button disabled={busy} onClick={() => setChange({ action: 'end', row })}>End debate</button>
            </div>
          </article>)}
          <footer>{people ? visible.length + ' of ' + profiles.length + ' profiles' : topics.length + ' of ' + debates.length + ' active debates'}
            {people && cursor && <button disabled={busy} onClick={() => load(key, tab, cursor)}>Load more profiles</button>}
          </footer>
        </div>
      </section>
      <dialog ref={dialog} aria-labelledby="action-title" onCancel={e => { if (busy) e.preventDefault(); else { setChange(undefined); setPreview(undefined); setLink(undefined); } }}>
        {link && <>
          <h2 id="action-title">Edit link for {link.name}</h2>
          <p>Expires {new Date(link.expires).toLocaleString()}. Copy it now. You won’t be able to view it again.</p>
          <input className="shared-link" aria-label="Private edit link" readOnly value={link.url} onFocus={e => e.target.select()}/>
          <p role="status">{copyStatus}</p>
          <div className="admin-actions">
            <button onClick={() => setLink(undefined)}>Done</button>
            {typeof navigator.share === 'function' && <button onClick={async () => {
              try { await navigator.share({ title: 'Edit ' + link.name, url: link.url }); }
              catch (err) { if ((err as Error).name !== 'AbortError') setCopyStatus('Sharing failed. Copy the link instead.'); }
            }}>Share</button>}
            <button className="primary-action" onClick={async () => setCopyStatus(await copyText(link.url))}>Copy link</button>
          </div>
        </>}
        {preview && <>
          <h2 id="action-title">{preview.name}</h2>
          <div className="admin-preview">
            {preview.hasPhotos && <p>Restoring this profile will also restore its photos. Photos are omitted from this review.</p>}
            {preview.profile.panel && <div>
              <strong>{preview.profile.panel.title}</strong>
              <small>{preview.profile.panel.subtitle}</small>
              <p>{preview.profile.panel.description}</p>
              {preview.profile.panel.facts?.map((fact, i) => <p key={i}>{fact.label} — {fact.value}</p>)}
              <small>{preview.profile.panel.source}</small>
              <small>{preview.profile.panel.photoCredit}</small>
              {preview.profile.panel.socialLinks?.map((address, i) => <p key={i}>{address}</p>)}
              {preview.profile.panel.questions?.map((item, i) => <p key={i}>{item.question} — {item.answer}</p>)}
              {preview.profile.panel.relatedSearches?.map((query, i) => <p key={i}>{query}</p>)}
            </div>}
            {preview.profile.results.map((result, i) => <div key={i}>
              <strong>{result.title}</strong>
              <small>{result.displayUrl} {result.date}</small>
              <p>{result.snippet}</p>
            </div>)}
          </div>
          <button onClick={() => setPreview(undefined)}>Close</button>
        </>}
        {change && <>
          <h2 id="action-title">{labels[change.action]}?</h2>
          <strong>{change.action === 'end' ? change.row.topic : change.row.name}</strong>
          <p>{descriptions[change.action]}</p>
          <div className="admin-actions"><button disabled={busy} onClick={() => setChange(undefined)}>Cancel</button>
            <button disabled={busy} className={change.action === 'delete' ? 'delete-action' : 'primary-action'}
              onClick={confirm}>{labels[change.action]}</button></div>
        </>}
      </dialog>
    </div>}
  </main>;
}

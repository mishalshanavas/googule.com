'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ADMIN_HEADER } from '../../../packages/shared/admin';
import { validDisplayUrl, validSearchPhrase, MAX_PROFILE_BYTES, firstName, ID_PATTERN, MAX_ALIASES, MAX_NAME_LENGTH, MAX_PHOTOS, MAX_RESULTS, RESULT_CATEGORIES, normalizeName, profilePath, searchPath, socialProfile, uniqueKeywords, type EditProfile, type Lookup, type Panel, type Profile, type Result } from '../../../packages/shared/profile';
import { copyText, responseData, write } from './api';
import { Challenge } from './challenge';
import { resultSite } from './results';
import { FileUp, ArrowDown, ArrowUp, ArrowLeft, ArrowRight, Download, Check, ChevronDown, Copy, Eye, PenLine, Plus, Save, Search, Trash2, X } from 'lucide-react';
import { ProfileAssistant } from './profile-assistant';
import { PlayfulPicker } from './playful-picker';
import { playfulResults, type DraftPreview, type DraftPhoto } from '../../../packages/shared/profile-draft';
import { creationMode, type CreationMode } from './creation-methods';
import { ProfileResults } from './profile-results';
import { PanelFields, validateSocialLinks } from './panel-fields';
import { demoProfiles, sampleName } from '../../../packages/shared/demo-profiles';
import { ProfileTabs, TabPanel, profileTabs, type ProfileSection } from './profile-tabs';
import { CreationOptions, ExamplePreview, ProfileDashboard } from './profile-dashboard';
import { hasResultContent, parseBrowserDraft, profileText, remapPhotos, type BrowserDraft } from './editor-state';

const draftKey = 'googule-create-draft-v1';

function readDraft(): BrowserDraft | undefined {
  const value = localStorage.getItem(draftKey);
  return value === null ? undefined : parseBrowserDraft(value);
}

const emptyResult: Result = { title: '', displayUrl: '', snippet: '' };
const emptyPanel: Panel = { title: '', description: '' };

function suggestedThumbnails(results: Result[], count: number) {
  if (!count) return results;
  const feature = results.findIndex(result => result.featured);
  let story = 0;
  return results.map((result, index) => {
    if (index === 0) return { ...result, thumbnail: 0 };
    if (index === feature && count > 1) return { ...result, thumbnail: count - 1 };
    if (result.category === 'news') return { ...result, thumbnail: ++story % count };
    return result;
  });
}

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

function photoBase64(photo: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read the photo. Choose it again.'));
    reader.readAsDataURL(photo);
  });
}

function getEditToken(id: string) {
  const token = window.googuleEditToken;
  delete window.googuleEditToken;
  try {
    const fromSession = sessionStorage.getItem('edit:' + id);
    return token ?? fromSession ?? '';
  } catch { return token ?? ''; }
}

export function Editor({ editing = false, admin, examplePhotos }: {
  examplePhotos?: string[];
  editing?: boolean;
  admin?: { id: string; key: string; back: () => void };
}) {
  const [mode, setMode] = useState<CreationMode>('manual');
  const [section, setSection] = useState<ProfileSection>('identity');
  const nextTab = profileTabs[profileTabs.findIndex(tab => tab.id === section) + 1];
  const [source, setSource] = useState('');
  const [savedDraft, setSavedDraft] = useState<string>();
  const [draftNotice, setDraftNotice] = useState('');
  const savedVersion = useRef<string | undefined>(undefined);
  const [review, setReview] = useState(false);
  const [linkedSources, setLinkedSources] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<DraftPhoto[]>([]);
  const [gallery, setGallery] = useState<(number | string)[]>([]);
  const [draftOrigin, setDraftOrigin] = useState<'ai' | 'import'>();
  const generated = !!draftOrigin;
  const autoThumbnails = useRef(false);
  const [active, setActive] = useState(editing ? -1 : 0);
  const [mobilePreview, setMobilePreview] = useState(false);
  const hiddenPanel = useRef<Panel | undefined>(undefined);
  const livePane = useRef<HTMLDivElement>(null);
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
  const invalidPhrase = !!query && !validSearchPhrase(query);
  const oversized = new TextEncoder().encode(JSON.stringify(profile)).length > MAX_PROFILE_BYTES;
  const savedKeywords = uniqueKeywords(keywords, query);
  const additions = tagText.split(',').map(value => value.trim().replace(/^"(.*)"$/, '$1'));
  // Saving includes the current input even if the user skips Add keyword.
  const aliases = uniqueKeywords([...savedKeywords, ...additions], query);
  const tagError = aliases.length > MAX_ALIASES ? 'Use up to ' + MAX_ALIASES + ' keywords.'
    : aliases.some(tag => !validSearchPhrase(tag))
      ? 'Use letters or numbers in each keyword, up to ' + MAX_NAME_LENGTH + ' characters. Leave out the leading #.' : '';
  function addKeywords() {
    if (tagError || busy || assisting || aliases.length === savedKeywords.length) return;
    setKeywords(aliases);
    setDraftNotice('');
    setTagText('');
    document.getElementById('search-tags')?.focus();
  }

  useEffect(() => {
    if (editing || !query || invalidPhrase || link) {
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
  }, [editing, query, invalidPhrase, link]);

  useEffect(() => {
    if (!editing) {
      try { setSavedDraft(readDraft()?.name); }
      catch { setDraftNotice('Could not read the saved draft in this browser.'); }
      const params = new URLSearchParams(location.search);
      setName(firstName(params).slice(0, MAX_NAME_LENGTH));
      setMode(creationMode(params.get('mode') ?? 'manual'));
      if (examplePhotos && params.get('template') === 'maple-quill') {
        const controller = new AbortController();
        void loadExample(examplePhotos, controller.signal);
        return () => controller.abort();
      }
      setLoaded(true);
      return;
    }
    const id = admin?.id ?? location.pathname.split('/')[2] ?? '';
    const editToken = admin?.key ?? initialToken.current ?? (initialToken.current = getEditToken(id));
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
          cache: 'no-store', headers: { [admin ? ADMIN_HEADER : 'x-googule-edit-token']: editToken },
        });
        const data = await responseData<EditProfile>(response);
        if (controller.signal.aborted) return;
        setEdit(data);
        if (data.photo === 'approved') setGallery(Array.from({ length: data.photoCount ?? 1 }, (_, i) => i));
        setName(data.name);
        setKeywords(data.aliases ?? []);
        setTagText('');
        setProfile(data.profile);
        setActive(data.profile.results.length === 1 ? 0 : -1);
      } catch (err) {
        if (!controller.signal.aborted) setError((err as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoaded(true);
      }
    });
    return () => controller.abort();
  }, [editing, admin?.id, admin?.key, examplePhotos]);

  async function loadExample(sources: string[], signal?: AbortSignal) {
    setProcessing(true);
    setImportError('');
    try {
      const photos = await Promise.all(sources.map(async src => {
        const timeout = AbortSignal.timeout(15000);
        const response = await fetch(src, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
        if (!response.ok) throw new Error();
        return photoBase64(await response.blob());
      }));
      if (signal?.aborted) return;
      setGallery(photos);
      setSuggestions([]);
      setLinkedSources([]);
      setSource('');
      setKeywords([]);
      setTagText('');
      setDraftNotice('');
      hiddenPanel.current = undefined;
      setDraftOrigin(undefined);
      autoThumbnails.current = false;
      setName(sampleName);
      setProfile(demoProfiles[sampleName]);
      setMode('manual');
      setActive(-1);
      setFilter('');
      setError('');
      setMessage('Maple Quill is an editable example. Choose an available name before publishing.');
    } catch {
      if (!signal?.aborted) setImportError('Could not load the example. Try again.');
    } finally {
      if (!signal?.aborted) {
        setProcessing(false);
        setLoaded(true);
      }
    }
  }

  function setResult(index: number, key: keyof Result, value: string | number | boolean | undefined) {
    if (key === 'thumbnail') autoThumbnails.current = false;
    setProfile((current) => ({ ...current, results: current.results.map((result, position) =>
      position === index ? { ...result, [key]: value } : result) }));
  }

  function moveResult(index: number, direction: -1 | 1) {
    const results = [...profile.results];
    const target = index + direction;
    [results[index], results[target]] = [results[target], results[index]];
    setDraftNotice('');
    setProfile({ ...profile, results });
    setFilter('');
    setActive(target);
  }

  function setPanel<K extends keyof Panel>(key: K, value: Panel[K]) {
    setDraftNotice('');
    setProfile((current) => ({ ...current, panel: { ...(current.panel ?? emptyPanel), [key]: value } }));
  }

  function changePhotos(next: (number | string)[]) {
    if (autoThumbnails.current && next.length > gallery.length) {
      setProfile(current => ({ ...current, results: suggestedThumbnails(current.results, next.length) }));
    }
    setDraftNotice('');
    setGallery(next);
    setError('');
    setMessage('');
  }

  function rearrangePhotos(index: number, makeMain: boolean) {
    autoThumbnails.current = false;
    const order = gallery.map((_, i) => i).filter(i => i !== index);
    if (makeMain) order.unshift(index);
    changePhotos(order.map(i => gallery[i]));
    setProfile(current => ({ ...current, results: remapPhotos(current.results, order) }));
  }

  async function choosePhotos(files: File[]) {
    if (!files.length || processing || busy) return;
    if (gallery.length + files.length > MAX_PHOTOS) {
      setError('Choose up to ' + MAX_PHOTOS + ' photos in total.');
      return;
    }
    setProcessing(true);
    try {
      const next = [...gallery];
      for (const file of files) {
        next.push(await photoBase64(await webp(file)));
      }
      changePhotos(next);
    } catch (err) { setError((err as Error).message); }
    finally { setProcessing(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!manual || busy || processing || assisting) return;
    if (review && (event.nativeEvent as SubmitEvent).submitter === null) return;
    if (!review && (taken || tagError || !profile.results.length)) {
      const target = taken || tagError ? 'identity' : 'results';
      setSection(target);
      requestAnimationFrame(() => document.querySelector<HTMLElement>(
        taken ? '#profile-name' : tagError ? '#search-tags' : '#results .result-tools button')?.focus());
      return;
    }
    if (!review) {
      for (const field of event.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input:not([type=file],[type=checkbox],[type=search]), textarea')) {
        const text = field.value.trim();
        const invalidText = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(field instanceof HTMLTextAreaElement ? text.replace(/[\r\n]/g, '') : text);
        field.setCustomValidity(field.required && !text ? 'Enter some text.' :
          field.value && !text ? 'Enter text or clear this field.' :
          invalidText ? 'Remove invisible control characters.' : '');
      }
      const nameInput = event.currentTarget.querySelector<HTMLInputElement>('#profile-name');
      nameInput?.setCustomValidity(invalidPhrase ? 'Use letters or numbers, without a leading # or invisible characters.' : '');
      for (const input of event.currentTarget.querySelectorAll<HTMLInputElement>('input[id^="url-"]')) {
        if (!validDisplayUrl(input.value.trim())) input.setCustomValidity('Enter a valid domain or web address.');
      }
      validateSocialLinks(event.currentTarget);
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
        const parent = invalid.closest('[role=tabpanel]');
        const tab = profileTabs.find(item => item.id === parent?.id);
        if (tab) setSection(tab.id);
        requestAnimationFrame(() => {
          invalid.focus();
          invalid.reportValidity();
        });
        return;
      }
      if (oversized) {
        event.currentTarget.querySelector('[role=alert]')?.scrollIntoView({ block: 'center' });
        return;
      }
      if (!query || taken || processing || !profile.results.length) return;
      setError('');
      setImportError('');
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
      const keepPrivate = edit?.photo === 'pending' && !gallery.length;
      if (edit) {
        const updated = await write<Pick<EditProfile, 'revision' | 'photo' | 'photoCount'>>('/api/profile/' + edit.id, {
          name, profile, aliases, revision: edit.revision,
          ...(keepPrivate ? { removePhoto: removal, publishPhoto: publishPhoto && !removal } : { gallery }),
        }, 'PUT', admin ? { adminKey: token } : token);
        setEdit({ ...edit, ...updated, name: name.trim(), photo: updated.photo, profile, aliases });
        setKeywords(aliases);
        setTagText('');
        setGallery(Array.from({ length: updated.photo === 'approved' ? updated.photoCount ?? 1 : 0 }, (_, i) => i));
        setRemoval(false);
        setReview(false);
        setPublishPhoto(false);
        setMessage('Changes saved.');
      } else {
        const created = await write<{ editLink: string }>('/api/profile', { name, profile, aliases, gallery, challenge });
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

  const pictures = gallery.map(item => typeof item === 'number'
    ? '/api/photo' + searchPath(edit?.name ?? name).slice(7) + '&index=' + item + '&v=' + edit?.revision
    : 'data:image/webp;base64,' + item);

  const title = link ? 'Profile published' : review ? 'Review profile' : editing ? 'Edit profile' : mode === 'import' ? 'Import JSON' : 'Create a profile';
  const status = query && !invalidPhrase && !editing ? (checkedName === query && availability ? availability : 'checking') : undefined;
  const taken = status === 'published' || status === 'unavailable';
  const canSave = profile.results.length > 0 && !!query && !invalidPhrase && !oversized && !assisting && !busy && !processing && !taken && !tagError && status !== 'checking' && !link && (editing || !!challenge);
  const publicUrl = profilePath(edit?.name ?? name);
  const availabilityText = {
    checking: 'Checking availability…',
    missing: 'Available',
    published: 'Already taken. Try a more specific name.',
    unavailable: 'Unavailable. Try a more specific name.',
    unknown: 'Availability will be checked when you publish.',
  };

  async function importFile(file: File) {
    if (!loaded || busy || processing || assisting) return;
    setImportError('');
    setAssisting(true);
    try {
      if (file.size > 32 * 1024) throw new Error('Choose a profile JSON file up to 32 KB.');
      const draft = await write<DraftPreview>('/api/profile-draft', { import: await file.text() });
      applyDraft(draft, 'import');
    } catch (failure) {
      setImportError((failure as Error).message);
      window.scrollTo(0, 0);
    } finally {
      setAssisting(false);
    }
  }

  function saveDraft() {
    if (editing || busy || processing || assisting) return;
    try {
      let previous;
      try { previous = readDraft(); }
      catch {
        if (!window.confirm('Cannot read the saved draft. Replace it with your current work?')) return;
      }
      if (previous && previous.version !== savedVersion.current &&
          !window.confirm('Replace the saved draft for “' + (previous.name || 'Untitled') + '” in this browser?')) return;
      const draft: BrowserDraft = {
        version: crypto.randomUUID(), name, source, profile, keywords, tagText, mode, section,
        gallery: gallery.filter(item => typeof item === 'string'), suggestions, linkedSources,
        hiddenPanel: hiddenPanel.current, origin: draftOrigin, autoThumbnails: autoThumbnails.current,
      };
      localStorage.setItem(draftKey, JSON.stringify(draft));
      savedVersion.current = draft.version;
      setSavedDraft(name);
      setDraftNotice('Draft saved in this browser.');
    } catch {
      setDraftNotice('Could not save the draft. Check browser storage and available space.');
    }
  }

  function resumeDraft() {
    try {
      const draft = readDraft();
      if (!draft) {
        setSavedDraft(undefined);
        setDraftNotice('The saved draft is no longer available.');
        return;
      }
      if ((populated || hiddenPanel.current || suggestions.length || name || source || gallery.length || keywords.length || tagText) &&
          !window.confirm('Replace your current work with the saved draft?')) return;
      savedVersion.current = draft.version;
      setMobilePreview(false);
      setName(draft.name);
      setSource(draft.source);
      setProfile(draft.profile);
      setGallery(draft.gallery);
      setSuggestions(draft.suggestions);
      setLinkedSources(draft.linkedSources);
      setKeywords(draft.keywords);
      setTagText(draft.tagText);
      setDraftOrigin(draft.origin);
      autoThumbnails.current = draft.autoThumbnails;
      hiddenPanel.current = draft.hiddenPanel;
      setSavedDraft(draft.name);
      setSection(draft.section);
      setMode(draft.mode);
      setReview(false);
      setActive(draft.profile.results.findIndex(item => !item.title.trim() || !item.displayUrl.trim() || !item.snippet.trim()));
      setFilter('');
      setMessage('');
      setError('');
      setImportError('');
      setDraftNotice('Draft restored.');
      window.scrollTo(0, 0);
    } catch {
      setDraftNotice('Could not open the saved draft in this browser.');
    }
  }

  function exportFile() {
    const json = profileText(name, profile);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'googule-profile.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const matching = profile.results.map(result =>
    [result.title, result.displayUrl, result.snippet].some(text => text.toLowerCase().includes(filter.trim().toLowerCase())));
  const populated = !!profile.panel || profile.results.some(hasResultContent);
  const panel = profile.panel;
  const facts = panel?.facts ?? [];
  const featuredCount = profile.results.filter(result => result.featured).length;
  function applyDraft(draft: DraftPreview, origin: 'ai' | 'import' = 'ai') {
    const importing = origin === 'import';
    const replace = populated || hiddenPanel.current || gallery.length || suggestions.length ||
      (importing && (name || source || keywords.length || tagText));
    if (replace && !window.confirm(importing ? 'Replace the current profile, keywords, bio and photos with this file?' :
      'Replace your current profile and photos with this draft?')) return false;
    if (importing) {
      setKeywords([]);
      setTagText('');
      setSource('');
    }
    setMessage('');
    setDraftNotice('');
    setImportError('');
    setMobilePreview(false);
    setLinkedSources(draft.linkedSources ?? []);
    setSuggestions(draft.photos ?? []);
    const selected = draft.photos?.length === 1 ? [draft.photos[0].base64] : [];
    setGallery(selected);
    setFilter('');
    setDraftOrigin(origin);
    autoThumbnails.current = origin === 'ai';
    setSection('identity');
    setReview(true);
    setName(draft.name);
    hiddenPanel.current = undefined;
    // JSON imports contain text only. A previous gallery index cannot identify a new photo.
    const results = draft.results.map(({ thumbnail, ...result }) => result);
    setProfile({ results: suggestedThumbnails(results, selected.length), panel: draft.panel });
    setMode('manual');
    setActive(-1);
    setError('');
    return true;
  }

  function addResult(result: Result, expand = true) {
    const first = profile.results[0];
    const blank = profile.results.length === 1 && !hasResultContent(first);
    const results = blank && result.title ? [result] : [...profile.results, result];
    setDraftNotice('');
    setProfile({ ...profile, results });
    setFilter('');
    if (!expand) setActive(-1);
    else if (!review) {
      setActive(results.length - 1);
      requestAnimationFrame(() => document.getElementById('title-' + (results.length - 1))?.focus());
    }
  }

  function changeName(next: string) {
    setName(next);
    if (hiddenPanel.current && normalizeName(hiddenPanel.current.title) === query) {
      hiddenPanel.current = { ...hiddenPanel.current, title: next };
    }
    if (profile.panel && normalizeName(profile.panel.title) === query) setPanel('title', next);
    // Keep untouched joke templates in sync without overwriting hand-written copy.
    if (!profile.results.some(item => item.displayUrl.startsWith('playground.example/'))) return;
    const before = playfulResults(name);
    const after = playfulResults(next);
    setProfile(current => ({ ...current, results: current.results.map(item => {
      const index = before.findIndex(({ result }) => result.displayUrl === item.displayUrl && result.snippet === item.snippet);
      return index < 0 ? item : { ...item, snippet: after[index].result.snippet };
    }) }));
  }

  const nameField = <div className="editor-field">
    <div className="editor-row">
      <label htmlFor="profile-name">Name or topic{!manual && ' (optional)'}</label>
      <span id="availability" role="status">{editing ? (query !== normalizeName(edit?.name ?? '') && 'Original link stays active') : invalidPhrase ? 'Use letters or numbers without a leading # or invisible characters.' : status && availabilityText[status]}</span>
    </div>
    <input id="profile-name" aria-describedby="availability" aria-invalid={taken || invalidPhrase} placeholder={manual ? 'Enter a name or topic' : 'Use the name from my link or bio'}
      required={manual} pattern={/^(?!\s*#).*[\p{L}\p{N}].*$/u.source}
      disabled={assisting || busy} maxLength={MAX_NAME_LENGTH} value={name} onChange={event => changeName(event.target.value)} />
  </div>;
  const tagsField = <div className="editor-field search-tags">
    <div className="editor-row">
      <label htmlFor="search-tags">Additional keywords</label>
      <span>{aliases.length} / {MAX_ALIASES}</span>
    </div>
    <div className="keyword-entry">
      <input id="search-tags" value={tagText} autoComplete="off" spellCheck={false} disabled={busy || assisting}
        placeholder="Nickname or handle" aria-describedby="tag-help" aria-invalid={!!tagError}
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
      ? 'This name or keyword is already included.' : 'Separate search phrases with commas.'}</p>
    {savedKeywords.length > 0 && <div className="keyword-list">
      {savedKeywords.map(keyword => <span key={keyword}>
        <button type="button" disabled={busy || assisting || !!tagText.trim()} aria-label={'Edit keyword ' + keyword}
          onClick={() => {
            setKeywords(savedKeywords.filter(item => item !== keyword));
            setDraftNotice('');
            setTagText(keyword);
            document.getElementById('search-tags')?.focus();
          }}>{keyword}</button>
        <button type="button" disabled={busy || assisting}
        aria-label={'Remove keyword ' + keyword} onClick={() => {
          setKeywords(savedKeywords.filter(item => item !== keyword));
          setDraftNotice('');
          setMessage('');
          setError('');
        }}><X size={13}/></button></span>)}
    </div>}
    {tagError && <p role="alert">{tagError}</p>}
  </div>;
  const photoControls = <div className="editor-fields photo-editor">
    <div className="editor-row">
      <p>All photos are public on save. The main photo appears first.</p>
      {gallery.length < MAX_PHOTOS && <label className="photo-upload">Add photos
        <input className="sr-only" multiple aria-label="Add photos" id="profile-photo" type="file"
          accept="image/jpeg,image/png,image/webp,image/avif" disabled={processing || busy}
          onChange={event => { void choosePhotos(Array.from(event.target.files ?? [])); event.target.value = ''; }}/>
      </label>}
    </div>
    {processing && <p role="status">Resizing photos…</p>}
    {!!gallery.length && <div className="photo-strip">
      {pictures.map((src, index) => <div key={index}>
        <img src={src} alt={'Profile photo ' + (index + 1)} />
        <button type="button" className="delete-photo" aria-label={'Remove photo ' + (index + 1)} disabled={processing || busy}
          onClick={() => rearrangePhotos(index, false)}><X size={16}/></button>
        {index === 0 ? <span>Main photo</span> : <button type="button" disabled={processing || busy}
          onClick={() => rearrangePhotos(index, true)}>Make main</button>}
      </div>)}
    </div>}
    {gallery.length < MAX_PHOTOS && suggestions.some(item => !gallery.includes(item.base64)) && <>
      <p>From your links</p>
      <div className="draft-photos">
        {suggestions.filter(item => !gallery.includes(item.base64)).map((item, index) =>
          <button key={index} type="button" disabled={processing || busy} onClick={() => changePhotos([...gallery, item.base64])}>
            <img src={'data:image/webp;base64,' + item.base64} alt={'Add suggested photo ' + (index + 1)} />{item.source}
          </button>)}
      </div>
    </>}
    {edit?.photo === 'pending' && (gallery.length ? <p>Saving replaces your private photo.</p> : <div className="editor-row">
      {removal ? <p>Private photo will be removed on save.</p> : admin || edit.delegated ? <p>Private photo</p> :
        <label className="option"><input type="checkbox" checked={publishPhoto}
          onChange={event => setPublishPhoto(event.target.checked)} />Publish my existing photo when I save</label>}
      <button type="button" onClick={() => setRemoval(!removal)}>{removal ? 'Undo removal' : 'Remove photo'}</button>
    </div>)}
  </div>;
  const playfulMenu = <PlayfulPicker name={name} disabled={busy} full={profile.results.length >= MAX_RESULTS}
    selected={({ result }) => profile.results.some(item => item.displayUrl === result.displayUrl)}
    toggle={({ result }) => {
      const existing = profile.results.find(item => item.displayUrl === result.displayUrl);
      if (existing) {
        if ((existing.title !== result.title || existing.snippet !== result.snippet || existing.category || existing.date || existing.featured || existing.thumbnail !== undefined) &&
          !window.confirm('Remove this customized result?')) return;
        setFilter('');
        setProfile({ ...profile, results: profile.results.filter(item => item !== existing) });
        setActive(-1);
      } else addResult(result, false);
      setDraftNotice('');
      setMessage('');
      setError('');
    }} />;

  const showLive = loaded && !review && !link && (!editing || !!edit);
  const showSample = !editing && !populated && !pictures.length && !!examplePhotos;
  function followResult(index: number) {
    const pane = livePane.current;
    if (!pane) return;
    const card = pane.querySelector<HTMLElement>('[data-result-index="' + index + '"]');
    pane.scrollTop = card ? card.offsetTop : 0;
  }
  useEffect(() => { if (showLive) followResult(section === 'results' ? active : -1); }, [active, section, showLive]);

  function editResult(index: number) {
    setMobilePreview(false);
    setMode('manual');
    setSection('results');
    setFilter('');
    setActive(index);
    requestAnimationFrame(() => {
      const input = document.getElementById('title-' + index);
      input?.focus({ preventScroll: true });
      input?.scrollIntoView({ block: 'center' });
    });
  }

  function togglePanel(enabled: boolean) {
    setDraftNotice('');
    const restored = hiddenPanel.current ?? { ...emptyPanel, title: name.trim() };
    hiddenPanel.current = enabled ? undefined : panel;
    setProfile({ ...profile, panel: enabled ? restored : undefined });
  }

  function switchSection(id: ProfileSection) {
    setSection(id);
    setMessage('');
    requestAnimationFrame(() => {
      document.getElementById('tab-' + id)?.focus({ preventScroll: true });
      document.querySelector('.profile-tabs')?.scrollIntoView({ block: 'nearest' });
      followResult(id === 'results' ? active : -1);
    });
  }

  function answerPrompt(tab: ProfileSection, selector: string) {
    setSection(tab);
    setReview(false);
    setError('');
    requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus());
  }

  const prompts = draftOrigin === 'ai' && review && panel && [
    !panel.subtitle && {
      question: 'How would you describe your role in one line?',
      open: () => answerPrompt('panel', '#profile-subtitle'),
    },
    facts.length < 2 && {
      question: 'Which fact about your work should stand out?',
      open: () => {
        setPanel('facts', [...facts, { label: '', value: '' }]);
        answerPrompt('panel', '[aria-label="Fact ' + (facts.length + 1) + ' label"]');
      },
    },
    !panel.socialLinks?.length && !profile.results.some(item => socialProfile(item.displayUrl)) && {
      question: 'Which public social profile should we link?',
      open: () => {
        setPanel('socialLinks', ['']);
        answerPrompt('links', '[data-social-link]');
      },
    },
    gallery.length > 0 && !panel.photoCredit && {
      question: 'Who should get photo credit?',
      open: () => answerPrompt('photo', '#photo-credit'),
    },
    !panel.questions?.length && {
      question: 'What do people often ask about your work?',
      open: () => {
        setPanel('questions', [{ question: '', answer: '' }]);
        answerPrompt('questions', '[aria-label="Question 1"]');
      },
    },
    !panel.relatedSearches?.length && {
      question: 'What related topic should visitors explore?',
      open: () => {
        setPanel('relatedSearches', ['']);
        answerPrompt('links', '[aria-label="Related search 1"]');
      },
    },
    profile.results.length < MAX_RESULTS && !profile.results.some(item => item.category === 'news') && {
      question: 'Is there a published news story about you?',
      open: () => {
        addResult({ ...emptyResult, category: 'news' });
        setActive(profile.results.length);
        answerPrompt('results', '#title-' + profile.results.length);
      },
    },
  ].filter(item => !!item);

  const displayName = panel?.title && normalizeName(panel.title) === query ? panel.title : name;
  return <ProfileDashboard canCreate={editing || !!link}>
      <div className="desk-intro">
        {admin && <button className="outline-action" type="button" disabled={busy || processing} onClick={admin.back}>
          <ArrowLeft size={15}/>Profiles</button>}
        <h1 ref={heading} tabIndex={-1}>{editing && edit && !review && !link ? displayName : title}</h1>
        <div className="draft-controls">
          {!editing && loaded && !link && <>
            {savedDraft !== undefined && <button type="button" className="outline-action" onClick={resumeDraft}
              disabled={busy || processing || assisting} title={savedDraft || 'Untitled'}>Resume draft</button>}
            {mode !== 'import' && <button type="button" className="outline-action" onClick={saveDraft}
              disabled={busy || processing || assisting}><Save size={16}/>Save draft</button>}
          </>}
          {populated && query && <button className="outline-action" type="button" onClick={exportFile}
            title="Download profile text without photos, keywords or private link"><Download size={15}/>Export JSON</button>}
        </div>
        {draftNotice && !link && <span className="draft-notice" role="status">{draftNotice}</span>}
      </div>
      {!editing && !review && !link && <CreationOptions mode={mode} disabled={!loaded || busy || assisting || processing}
        select={next => {
          setMode(next);
          setMobilePreview(false);
          setImportError('');
          setError('');
          const url = new URL(location.href);
          url.searchParams.set('mode', next);
          url.searchParams.delete('template');
          history.replaceState(history.state, '', url);
        }} />}
      {showLive && <aside className={'live-preview' + (mobilePreview ? ' preview-open' : '')} aria-label="Live preview" inert={busy || processing || assisting}>
        <button type="button" className="toggle-preview" aria-expanded={mobilePreview}
          onClick={() => { setMobilePreview(!mobilePreview); requestAnimationFrame(() => followResult(section === 'results' ? active : -1)); }}>
          <Eye size={16}/>{mobilePreview ? 'Hide preview' : showSample ? 'Preview example' : 'Live preview'}
          <ChevronDown size={16}/>
        </button>
        <div className="editor-row"><h2><Eye size={17}/>{showSample ? 'Example profile' : 'Live preview'}</h2><span>{!showSample && name.trim()}</span></div>
        <div ref={livePane} className="live-body" tabIndex={0} aria-label="Preview of search results">
          {showSample ? <ExamplePreview pictures={examplePhotos} useTemplate={() => {
            if ((name || source || keywords.length || tagText || hiddenPanel.current || suggestions.length) &&
                !window.confirm('Replace your current work with the Maple Quill example?')) return;
            setSection('identity');
            setMobilePreview(false);
            void loadExample(examplePhotos);
          }}/> : populated || pictures.length ? <ProfileResults preview profile={profile} name={name.trim()} pictures={pictures} onEdit={editResult} /> :
            <p>Enter a result to see how it will appear in search.</p>}
        </div>
      </aside>}
      {importError && <p role="alert">{importError}</p>}
      {!loaded ? <p role="status">Loading…</p> : link ? <section className="published-profile">
        <p>Your results are online. {gallery.length > 0 && 'Your photos are public.'}</p>
        <div className="editor-actions">
          <a className="solid" href={publicUrl} target="_blank" rel="noopener noreferrer">Open search page <ArrowRight size={16}/></a>
          <button onClick={async () => setMessage(await copyText(location.origin + publicUrl))}><Copy size={16}/>Copy search link</button>
        </div>
        <h2>Private edit link</h2>
        <p>Save this link to edit your keywords, results, knowledge panel and photo later. Anyone with the link can make changes. Your original search link keeps working if you change the name.</p>
        <input aria-label="Private edit link" id="private-link" readOnly value={link} onFocus={event => event.currentTarget.select()} />
        <div className="editor-actions">
          <button onClick={async () => setMessage(await copyText(link))}><Copy size={16}/>Copy edit link</button>
          <a href={link}>Edit profile <ArrowRight size={16}/></a>
        </div>
        <p role="status">{message}</p>
      </section> : editing && !edit ? <p role="alert">{error}</p> : <form noValidate onFocus={event => {
        const field = event.target;
        if (field.matches('input:not(.sr-only), textarea, select')) {
          requestAnimationFrame(() => {
            if (document.activeElement !== field) return;
            const bounds = field.getBoundingClientRect();
            const top = Math.max(document.querySelector('.desk-bar')?.getBoundingClientRect().bottom ?? 0, document.querySelector('.live-preview .toggle-preview')?.getBoundingClientRect().bottom ?? 0,
              mobilePreview && window.innerWidth < 1100 ? livePane.current?.getBoundingClientRect().bottom ?? 0 : 0);
            const bottom = field.closest('form')?.querySelector(':scope > .editor-actions')?.getBoundingClientRect().top;
            if (bounds.top < top + 8 || bounds.bottom > (bottom ?? innerHeight - 56) - 8) {
              field.scrollIntoView({ block: 'center' });
            }
          });
        }
        const row = field.closest<HTMLElement>('.result-record');
        if (row) followResult(Number(row.dataset.index));
        else if (field.closest('#identity, #photo, #panel')) followResult(-1);
      }} onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement &&
            ((review && event.target.type === 'text') || event.target.type === 'search')) event.preventDefault();
      }} inert={busy || processing || assisting} aria-busy={busy || processing || assisting} onSubmit={save} onChange={() => {
        setMessage('');
        setDraftNotice('');
        setImportError('');
        setError('');
      }}>
        {oversized && <p role="alert">Profile exceeds 12 KiB. Shorten the text or remove results before publishing.</p>}
        {review ? <section className="profile-review">
          {generated ? nameField : <div className="review-query"><Search size={18}/>{name.trim()}</div>}
          {tagsField}
          {generated && <>
            {prompts && prompts.length > 0 && <div className="draft-prompts">
              <h2>Complete your profile <small>Optional</small></h2>
              {prompts.map(item => <button type="button" key={item.question} onClick={item.open} disabled={busy || processing}>
                {item.question}<ArrowRight size={16}/>
              </button>)}
            </div>}
            {linkedSources.length > 0 && <details className="optional-fields">
              <summary>Related pages read ({linkedSources.length})<ChevronDown size={15}/></summary>
              {linkedSources.map(url => <p key={url}><a href={url} rel="noopener noreferrer" target="_blank">{url}</a></p>)}
            </details>}
            <h2>Photos <small>{gallery.length} / {MAX_PHOTOS}</small></h2>
            {draftOrigin === 'ai' && gallery.length < MAX_PHOTOS &&
              <p>{gallery.length ? 'Which other photos should appear in the gallery?' : 'Which photo should lead your profile?'}</p>}
            {photoControls}
            {playfulMenu}
            {!profile.results.length && <p role="alert">Add at least one search result.</p>}
          </>}
          {!generated && (gallery.length > 0 || (publishPhoto && !removal)) && <p>Photos will be public when you {editing ? 'save' : 'publish'}.</p>}
          <ProfileResults preview profile={profile} pictures={pictures} name={name.trim()} />
          {!editing && <Challenge key={attempt} action="create" onToken={setChallenge} />}
          {status === 'checking' && !generated && <p role="status">Checking availability…</p>}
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
          {mode === 'ai' && <section className="identity">
            <div className="section-caption"><h2>Draft with Googule AI</h2><p>Use a public portfolio or a short bio to generate your first results.</p></div>
            {nameField}
            {tagsField}
          </section>}
          {mode === 'import' && <section className="editor-fields import-panel">
            <h2>Import a profile</h2>
            <p>Choose an exported JSON file to review and edit before publishing.</p>
            <label htmlFor="draft-file"><FileUp size={20}/>Choose JSON file</label>
            <input className="sr-only" id="draft-file" type="file" accept=".json,application/json" disabled={assisting} onChange={event => {
              const file = event.target.files?.[0];
              if (file) void importFile(file);
              event.target.value = '';
            }}/>
            <p role="status">{assisting ? 'Reading draft…' : 'JSON file, up to 32 KB'}</p>
          </section>}
          {!editing && mode === 'ai' && <ProfileAssistant name={name} source={source} setSource={setSource} onApply={applyDraft} onBusy={setAssisting} taken={taken || !!tagError || invalidPhrase || status === 'checking'}/>}
          {mode === 'ai' && populated && <button className="resume-draft" type="button" disabled={assisting}
            onClick={() => { setMode('manual'); setError(''); setImportError(''); }}>
            <ArrowLeft size={16}/>Return to your draft
          </button>}
          {manual && <>
            <ProfileTabs active={section} select={switchSection} />
            <TabPanel id="identity" active={section}>
              <div className="section-caption"><h2>Profile details</h2>
                <p>Choose how people will find your profile on Googule.</p></div>
              <div className="identity">{nameField}{tagsField}</div>
            </TabPanel>
            <TabPanel id="results" active={section}>
              <div className="result-fields">
                <div className="editor-row result-tools">
                  <h2>Search results <small>{profile.results.length} / {MAX_RESULTS}</small></h2>
                  {profile.results.length > 1 && <label className="result-filter"><Search size={15}/>
                    <input type="search" placeholder="Filter by title, site or snippet" aria-label="Filter search results"
                      value={filter} onKeyDown={event => {
                        if (event.key === 'Escape') setFilter('');
                      }} onChange={event => { setFilter(event.target.value); setActive(-1); }}/></label>}
                  <button className="solid" type="button" disabled={profile.results.length >= MAX_RESULTS}
                    onClick={() => addResult({ ...emptyResult })}><Plus size={16}/>Add result</button>
                </div>
                {profile.results.length > 0 && <>
                  <div className="record-columns" aria-hidden="true"><span>Title</span><span>Source</span><span>Category</span><span>Actions</span></div>
                  {!matching.some(Boolean) && active < 0 && <p role="status">No matching results. <button type="button" onClick={() => setFilter('')}>Clear filter</button></p>}
                </>}
                {profile.results.map((result, index) => <div className="result-record" key={index} data-index={index}
                  hidden={profile.results.length > 1 && !matching[index] && index !== active}>
                  <details className="result-entry" open={active === index}>
                  <summary onClick={event => { event.preventDefault(); setActive(active === index ? -1 : index); }}>
                    <span><ChevronDown size={15}/>{resultSite(result.displayUrl) && <img alt="" width={16} height={16} src={resultSite(result.displayUrl)?.favicon}/>}
                      <span>{result.title || 'Result ' + (index + 1)}</span></span>
                    <span>{result.displayUrl.startsWith('playground.example/') ? 'Playful result' : result.displayUrl || '—'}</span>
                    <span>{result.category ? RESULT_CATEGORIES[result.category] : 'General'}</span>
                  </summary>
                  <div className="editor-fields">
                    <div className="editor-field">
                      <label htmlFor={'title-' + index}>Title</label>
                      <input id={'title-' + index} required pattern={/.*\S.*/.source} maxLength={100} placeholder="Page or project title"
                        value={result.title} onChange={event => setResult(index, 'title', event.target.value)} />
                    </div>
                    <div className="editor-field">
                      <label htmlFor={'url-' + index}>Page URL</label>
                      <input id={'url-' + index} required maxLength={180} placeholder="Paste the page URL" autoCapitalize="none" spellCheck={false}
                        value={result.displayUrl} onChange={event => setResult(index, 'displayUrl', event.target.value)} />
                    </div>
                    <div className="editor-field">
                      <label htmlFor={'snippet-' + index}>Snippet</label>
                      <textarea id={'snippet-' + index} required rows={3} maxLength={320} placeholder="What will people find on this page?"
                        value={result.snippet} onChange={event => setResult(index, 'snippet', event.target.value)} />
                    </div>
                    <div className="editor-pair extra-fields">
                      <label>Category<select value={result.category ?? ''} onChange={event => setResult(index, 'category', event.target.value)}>
                          <option value="">General</option>
                          {Object.entries(RESULT_CATEGORIES).map(([category, label]) => <option key={category} value={category}>{label}</option>)}
                      </select></label>
                      <label>Date (optional)<input type="date" max="9999-12-31" value={result.date ?? ''} onChange={event => setResult(index, 'date', event.target.value)} /></label>
                    </div>
                    <div className="editor-pair extra-fields">
                      <label>Thumbnail
                        <select value={result.thumbnail ?? ''} disabled={!gallery.length}
                          onChange={event => setResult(index, 'thumbnail', event.target.value === '' ? undefined : Number(event.target.value))}>
                          <option value="">{gallery.length ? 'No thumbnail' : 'Add a photo in Photos'}</option>
                          {gallery.map((_, i) => <option key={i} value={i}>Photo {i + 1}{i === 0 ? ' (main)' : ''}</option>)}
                        </select>
                      </label>
                      <label className="option">
                        <input type="checkbox" checked={!!result.featured} disabled={!result.featured && featuredCount >= 2}
                          onChange={event => setResult(index, 'featured', event.target.checked || undefined)} />
                        Feature at top ({featuredCount}/2)
                      </label>
                    </div>
                  </div>
                  </details>
                  <div className="result-controls">
                    <button type="button" aria-label={'Edit result ' + (index + 1)} onClick={() => editResult(index)}><PenLine size={15}/></button>
                    <button type="button" aria-label="Move result up" disabled={index === 0} onClick={() => moveResult(index, -1)}><ArrowUp size={16}/></button>
                    <button type="button" aria-label="Move result down" disabled={index === profile.results.length - 1} onClick={() => moveResult(index, 1)}><ArrowDown size={16}/></button>
                    <button type="button" aria-label="Remove result" onClick={() => {
                      setDraftNotice('');
                      setProfile({ ...profile, results: profile.results.filter((_, i) => i !== index) });
                      setActive(-1);
                      setFilter('');
                    }}><Trash2 size={16}/></button>
                  </div>
                </div>)}
                {!profile.results.length && <p role="alert">Add at least one search result.</p>}
                {playfulMenu}
              </div>
            </TabPanel>
            <TabPanel id="photo" active={section}>
              <h2>Photos <small>{gallery.length} / {MAX_PHOTOS}</small></h2>
              {photoControls}
              {panel && <label>Photo credit (optional)
                <input id="photo-credit" value={panel.photoCredit ?? ''} maxLength={80} placeholder="Photographer or source"
                  onChange={event => setPanel('photoCredit', event.target.value)} />
              </label>}
            </TabPanel>
            <TabPanel id="panel" active={section}>
              <div className="editor-fields">
                <label className="option"><input type="checkbox" checked={!!panel} onChange={event => togglePanel(event.target.checked)}/>Show a summary beside the results</label>
                {panel && <>
                  <label>Panel title<input required pattern={/.*\S.*/.source} maxLength={100} value={panel.title} onChange={event => setPanel('title', event.target.value)} /></label>
                  <label>Subtitle (optional)<input id="profile-subtitle" maxLength={100} value={panel.subtitle ?? ''} onChange={event => setPanel('subtitle', event.target.value)} /></label>
                  <label>Description<textarea required maxLength={600} rows={3} value={panel.description} onChange={event => setPanel('description', event.target.value)} /></label>
                  <label>Source (optional)<input maxLength={180} value={panel.source ?? ''} onChange={event => setPanel('source', event.target.value)} /></label>
                  <p>The first two facts appear above the results.</p>
                  {facts.map((fact, index) => <div className="fact-row" key={index}>
                    <input aria-label={'Fact ' + (index + 1) + ' label'} placeholder="Fact name" required pattern={/.*\S.*/.source} maxLength={60}
                      value={fact.label} onChange={event => setPanel('facts', facts.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} />
                    <input aria-label={'Fact ' + (index + 1) + ' value'} placeholder={fact.label.trim().toLowerCase() === 'location' ? 'City, country' : 'Details'} required pattern={/.*\S.*/.source} maxLength={180}
                      value={fact.value} onChange={event => setPanel('facts', facts.map((item, i) => i === index ? { ...item, value: event.target.value } : item))} />
                    <button type="button" aria-label={'Remove fact ' + (index + 1)} onClick={() => setPanel('facts', facts.filter((_, i) => i !== index))}><Trash2 size={16}/></button>
                  </div>)}
                  {facts.length < 10 && <button type="button" onClick={() => setPanel('facts', [...facts, { label: '', value: '' }])}><Plus size={16}/>Add fact</button>}
                </>}
              </div>
            </TabPanel>
            {(['links', 'questions'] as const).map(id => <TabPanel key={id} id={id} active={section}>
              {panel ? <PanelFields section={id} panel={panel} update={setPanel} /> :
                <div className="editor-fields">
                  <p>Set up the About section to add {id === 'links' ? 'social profiles and related searches' : 'questions and answers'}.</p>
                  <button type="button" className="outline-action" onClick={() => {
                    togglePanel(true);
                    switchSection('panel');
                  }}>Set up About <ArrowRight size={15}/></button>
                </div>}
            </TabPanel>)}
            {error && <p role="alert">{error}</p>}
            <p role="status">{message}</p>
            <div className="editor-actions">
              {editing && <a href={publicUrl} target="_blank" rel="noopener noreferrer">View search</a>}
              <button className={!editing && !nextTab ? 'solid' : undefined} type="submit" disabled={processing}>
                <Eye size={17}/>{editing ? 'Preview' : 'Review profile'}
              </button>
              {!editing && nextTab && <button type="button" className="solid"
                onClick={() => switchSection(nextTab.id)}>Next · {nextTab.label}<ArrowRight size={15}/></button>}
              {editing && <button className="solid" type="submit" value="save" disabled={processing}>
                {busy ? 'Saving…' : 'Save changes'} <Check size={16}/>
              </button>}
            </div>
          </>}
        </>}
      </form>}
  </ProfileDashboard>;
}

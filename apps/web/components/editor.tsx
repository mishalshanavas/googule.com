'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ADMIN_HEADER } from '../../../packages/shared/admin';
import { validDisplayUrl, validSearchPhrase, MAX_PROFILE_BYTES, firstName, ID_PATTERN, MAX_ALIASES, MAX_NAME_LENGTH, MAX_PHOTOS, MAX_RESULTS, RESULT_CATEGORIES, normalizeName, profilePath, searchPath, uniqueKeywords, type EditProfile, type Lookup, type Panel, type Profile, type Result } from '../../../packages/shared/profile';
import { copyText, responseData, write } from './api';
import { Challenge } from './challenge';
import { AddFields, type Addition } from './add-fields';
import { InlineText, TextInput } from './inline-text';
import { BlockHandle, reorder } from './block-handle';
import { ResultSource } from './results';
import { Camera, FileText, Tags, Image as ImageIcon, NotebookText, Ellipsis, CircleCheck, LockKeyhole, FileUp, ArrowDown, ArrowUp, ArrowLeft, ArrowRight, Download, Check, ChevronDown, Copy, Eye, PenLine, Plus, Save, Search, Trash2, X } from 'lucide-react';
import { ProfileAssistant } from './profile-assistant';
import { PlayfulPicker } from './playful-picker';
import { playfulResults, type DraftPreview, type DraftPhoto } from '../../../packages/shared/profile-draft';
import { creationMode, type CreationMode } from './creation-methods';
import { ProfileResults, ProfileReview } from './profile-results';
import { AboutFields, editableLists, MoveButtons, PanelFields, validatePanelFields } from './panel-fields';
import { demoProfiles, sampleName } from '../../../packages/shared/demo-profiles';
import { ProfileTabs, profileTabs, type ProfileSection } from './profile-tabs';
import { CreationOptions, ExampleActions, ProfileDashboard } from './profile-dashboard';
import { hasResultContent, parseBrowserDraft, profileText, remapPhotos, type BrowserDraft } from './editor-state';

const draftKey = 'googule-create-draft-v1';

function readDraft(): BrowserDraft | undefined {
  const value = localStorage.getItem(draftKey);
  return value === null ? undefined : parseBrowserDraft(value);
}

const emptyResult: Result = { title: '', displayUrl: '', snippet: '' };

function suggestedThumbnails(results: Result[], count: number) {
  if (!count) return results;
  const feature = results.findIndex(result => result.featured);
  let story = 0;
  return results.map((result, index) => {
    if (index === 0) return { ...result, thumbnail: 0 };
    if (index === feature && count > 1) return { ...result, thumbnail: count - 1 };
    if (result.category === 'news' || result.category === 'stories') return { ...result, thumbnail: ++story % count };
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
  const [source, setSource] = useState('');
  const [savedDraft, setSavedDraft] = useState<string>();
  const [draftNotice, setDraftNotice] = useState('');
  const savedVersion = useRef<string | undefined>(undefined);
  const [review, setReview] = useState(false);
  const [linkedSources, setLinkedSources] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<DraftPhoto[]>([]);
  const [gallery, setGallery] = useState<(number | string)[]>([]);
  const [draftOrigin, setDraftOrigin] = useState<'ai' | 'import'>();
  const autoThumbnails = useRef(false);
  const [active, setActive] = useState(-1);
  const [optionsOpen, setOptionsOpen] = useState(-1);
  const hiddenPanel = useRef<Panel | undefined>(undefined);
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
  useEffect(() => {
    if ((!message && !draftNotice) || link) return;
    const timer = window.setTimeout(() => {
      setMessage('');
      setDraftNotice('');
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [draftNotice, message, link]);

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
        setActive(-1);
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
      setMessage('');
      window.scrollTo(0, 0);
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

  function moveResult(index: number, target: number) {
    setDraftNotice('');
    setProfile({ ...profile, results: reorder(profile.results, index, target) });
    setFilter('');
    setActive(active === index ? target : -1);
    setOptionsOpen(optionsOpen === index ? target : -1);
    setMessage('Moved result to position ' + (target + 1) + '.');
  }

  function setPanel<K extends keyof Panel>(key: K, value: Panel[K]) {
    setDraftNotice('');
    const fallback = panelBase();
    hiddenPanel.current = undefined;
    setProfile(current => {
      const next = { ...(current.panel ?? fallback), [key]: value };
      // Removing the final item should not bring the automatic suggestions back.
      if ((key === 'questions' || key === 'relatedSearches' || key === 'socialLinks') &&
          Array.isArray(value) && !value.length && !next.hiddenSections?.includes(key)) {
        next.hiddenSections = [...(next.hiddenSections ?? []), key];
      }
      return { ...current, panel: next };
    });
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
    orderPhotos(order);
  }

  function orderPhotos(order: number[]) {
    autoThumbnails.current = false;
    changePhotos(order.map(i => gallery[i]));
    setProfile(current => ({ ...current, results: remapPhotos(current.results, order) }));
  }

  async function choosePhotos(files: File[], replace?: number) {
    if (!files.length || processing || busy) return;
    if (replace === undefined && gallery.length + files.length > MAX_PHOTOS) {
      setError('Choose up to ' + MAX_PHOTOS + ' photos in total.');
      return;
    }
    setProcessing(true);
    try {
      const next = [...gallery];
      for (const file of files) {
        const image = await photoBase64(await webp(file));
        if (replace === undefined) next.push(image);
        else next[replace] = image;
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
      if (tagError) document.querySelector('#keywords')?.setAttribute('open', '');
      setSection(target);
      requestAnimationFrame(() => document.querySelector<HTMLElement>(
        taken ? '#profile-name' : tagError ? '#search-tags' : '#add-result')?.focus());
      return;
    }
    if (!review) {
      for (const field of event.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input:not([type=file],[type=checkbox],[type=search]), textarea')) {
        // Untouched suggestions are derived for display and are not part of the submitted profile.
        if (field.closest('[data-automatic]')) {
          field.setCustomValidity('');
          continue;
        }
        const text = field.value.trim();
        const invalidText = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(field instanceof HTMLTextAreaElement ? text.replace(/[\r\n]/g, '') : text);
        field.setCustomValidity(field.required && !text ? 'Enter some text.' :
          field.value && !text ? 'Enter text or clear this field.' :
          field.maxLength >= 0 && text.length > field.maxLength ? 'Shorten this field to ' + field.maxLength + ' characters.' :
          invalidText ? 'Remove invisible control characters.' : '');
      }
      const nameInput = event.currentTarget.querySelector<HTMLInputElement>('#profile-name');
      nameInput?.setCustomValidity(invalidPhrase ? 'Use letters or numbers, without a leading # or invisible characters.' : '');
      for (const input of event.currentTarget.querySelectorAll<HTMLInputElement>('input[id^="url-"]')) {
        if (!validDisplayUrl(input.value.trim())) input.setCustomValidity('Enter a valid domain or web address.');
      }
      validatePanelFields(event.currentTarget);
      const invalid = event.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:invalid, textarea:invalid');
      if (invalid) {
        setFilter('');
        const row = invalid.closest<HTMLElement>('[data-result-index]');
        if (row) {
          row.hidden = false;
          const index = Number(row.dataset.resultIndex);
          setActive(index);
          if (invalid.closest('.extra-fields')) setOptionsOpen(index);
        }
        for (let details = invalid.closest('details'); details; details = details.parentElement?.closest('details') ?? null) {
          details.open = true;
        }
        const parent = invalid.closest('.preview-block,.editable-section');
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

  const title = link ? 'Profile published' : review ? 'Review profile' : editing ? 'Edit profile' : mode === 'import' ? 'Import JSON' : mode === 'ai' ? 'Googule AI' : 'New profile';
  const status = query && !invalidPhrase && !editing ? (checkedName === query && availability ? availability : 'checking') : undefined;
  const taken = status === 'published' || status === 'unavailable';
  const publicUrl = profilePath(edit?.name ?? name);
  const availabilityText = {
    checking: 'Checking availability…',
    missing: 'Available',
    published: 'Already taken. Try a more specific name.',
    unavailable: 'Unavailable. Try a more specific name.',
    unknown: 'Availability will be checked when you publish.',
  };

  const nameProblem = !query ? 'Enter a name or topic.' :
    invalidPhrase ? 'Use letters or numbers and remove any leading #.' :
    taken ? availabilityText[status] : '';
  const blocker = busy ? undefined :
    processing ? { text: 'Finishing photo processing…' } :
    assisting ? { text: 'Finishing your draft…' } :
    nameProblem ? { text: nameProblem, target: 'profile-name', action: 'Edit name' } :
    tagError ? { text: tagError, target: 'search-tags', action: 'Edit keywords' } :
    !profile.results.length ? { text: 'Add a search result to continue.', target: 'results', action: 'Add result' } :
    oversized ? { text: 'Profile exceeds 12 KiB. Shorten text or remove a result.', target: 'results', action: 'Edit results' } :
    status === 'checking' ? { text: 'Checking name availability…' } :
    !editing && !challenge ? { text: 'Complete verification to publish.', target: 'verification', action: 'Go to verification' } :
    undefined;
  const canSave = !busy && !link && !blocker;

  function fixBlocker() {
    const target = blocker?.target;
    if (!target) return;
    if (target === 'search-tags') return answerPrompt('identity', '#search-tags');
    if (target === 'results') return answerPrompt('results', '#add-result');
    if (target === 'profile-name') return answerPrompt('identity', '#profile-name');
    const field = document.getElementById(target);
    field?.closest('details')?.setAttribute('open', '');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center' });
  }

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
      setSection(draft.section === 'results' ? 'identity' : draft.section);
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
    setLinkedSources(draft.linkedSources ?? []);
    setSuggestions(draft.photos ?? []);
    const selected = draft.photos?.length === 1 ? [draft.photos[0].base64] : [];
    setGallery(selected);
    setFilter('');
    setDraftOrigin(origin);
    autoThumbnails.current = origin === 'ai';
    setSection('identity');
    setReview(false);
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
    const results = blank && hasResultContent(result) ? [result] : [...profile.results, result];
    setDraftNotice('');
    setProfile({ ...profile, results });
    setFilter('');
    setOptionsOpen(-1);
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

  const nameField = <div className={manual ? "document-title" : "editor-field"}>
    <div className="editor-row">
      <label htmlFor="profile-name">Name or topic{!manual && ' (optional)'}</label>
      <span id="availability" role="status">{editing ? (query !== normalizeName(edit?.name ?? '') && 'Original link stays active') : invalidPhrase ? 'Use letters or numbers without a leading # or invisible characters.' : status && availabilityText[status]}</span>
    </div>
    <input id="profile-name" autoComplete="off" onFocus={() => setSection('identity')} aria-describedby="availability" aria-invalid={taken || invalidPhrase} placeholder={manual ? 'Untitled profile' : 'Use the name from my link or bio'}
      required={manual} pattern={/^(?!\s*#).*[\p{L}\p{N}].*$/u.source}
      disabled={assisting || busy} maxLength={MAX_NAME_LENGTH} value={name} onChange={event => changeName(event.target.value)} />
  </div>;
  const tagsField = <div className="editor-field search-tags">
    <div className="editor-row">
      <label htmlFor="search-tags">Keywords <small>(optional)</small></label>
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
      ? 'This name or keyword is already included.' : 'Separate keywords with commas.'}</p>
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
      {pictures.map((src, index) => <div key={index} data-group="photos" data-position={index}>
        <BlockHandle group="photos" label={'photo ' + (index + 1)} index={index} count={pictures.length}
          move={target => orderPhotos(reorder(gallery.map((_, i) => i), index, target))}/>
        <img src={src} alt={'Profile photo ' + (index + 1)} />
        <button type="button" className="delete-photo" aria-label={'Remove photo ' + (index + 1)} disabled={processing || busy}
          onClick={() => rearrangePhotos(index, false)}><X size={16}/></button>
        {index === 0 ? <span>Main photo</span> : <button type="button" disabled={processing || busy}
          onClick={() => rearrangePhotos(index, true)}>Make main</button>}
        <div className="photo-changes">
          <label>Replace<input type="file" className="sr-only" aria-label={'Replace photo ' + (index + 1)}
            accept="image/jpeg,image/png,image/webp,image/avif" disabled={processing || busy}
            onChange={event => { void choosePhotos(Array.from(event.target.files ?? []), index); event.target.value = ''; }}/></label>
          <MoveButtons items={gallery.map((_, i) => i)} index={index} label={'photo ' + (index + 1)} change={orderPhotos}/>
        </div>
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

  const building = loaded && !review && !link && (!editing || !!edit);
  function editResult(index: number, field = 'title', options = false) {
    setSection('results');
    setFilter('');
    setOptionsOpen(options ? index : -1);
    setActive(index);
    requestAnimationFrame(() => {
      const input = document.getElementById(field + '-' + index);
      input?.focus({ preventScroll: true });
      input?.scrollIntoView({ block: 'nearest' });
    });
  }

  function panelBase(): Panel {
    return panel ?? hiddenPanel.current ?? { title: name.trim(), description: profile.results[0]?.snippet ?? '' };
  }

  function hidePanel() {
    hiddenPanel.current = panel;
    setProfile({ ...profile, panel: undefined });
    setDraftNotice('');
    openBlock('panel');
  }

  const defaults = editableLists(profile, name.trim());

  function addField(field: Addition) {
    setFilter('');
    setMessage('');
    setDraftNotice('');
    if (field === 'keywords') return openBlock('keywords', '#search-tags');
    if (field === 'photo') {
      document.getElementById('profile-photo')?.click();
      return;
    }
    if (field === 'playful') return openBlock('playful', 'select');
    if (field === 'result' || field === 'featured' || field === 'stories' || field === 'news') {
      return addResult({ ...emptyResult, ...(field === 'featured' ? { featured: true } :
        field === 'result' ? {} : { category: field }) });
    }
    const next = { ...panelBase() };
    const lists = !panel && hiddenPanel.current ? editableLists({ ...profile, panel: next }, name.trim()) : defaults;
    if (next.hiddenSections) next.hiddenSections = next.hiddenSections.filter(key => key !== field);
    let selector: string;
    let tab: ProfileSection = 'panel';
    switch (field) {
      case 'facts':
        next.facts = [...(next.facts ?? []), { label: '', value: '' }];
        selector = '[aria-label="Fact ' + next.facts.length + ' label"]';
        break;
      case 'questions':
        next.questions = [...lists.questions, { question: '', answer: '' }];
        selector = '[aria-label="Question ' + next.questions.length + '"]';
        tab = 'questions';
        break;
      case 'socialLinks':
        next.socialLinks = [...lists.socialLinks, ''];
        selector = '[aria-label="Social profile ' + next.socialLinks.length + '"]';
        tab = 'links';
        break;
      case 'relatedSearches':
        next.relatedSearches = [...lists.relatedSearches, ''];
        selector = '[aria-label="Related search ' + next.relatedSearches.length + '"]';
        tab = 'links';
        break;
      case 'subtitle': next.subtitle ??= ''; selector = '#profile-subtitle'; break;
      case 'source': next.source ??= ''; selector = '#panel-source'; break;
      case 'photoCredit': next.photoCredit ??= ''; selector = '#photo-credit'; tab = 'photo'; break;
      case 'website': next.website ??= ''; selector = '#profile-website'; break;
      case 'description': selector = '#about-description'; break;
    }
    hiddenPanel.current = undefined;
    setProfile({ ...profile, panel: next });
    answerPrompt(tab, selector);
  }

  function openBlock(id: string, selector?: string) {
    setFilter('');
    requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target) return;
      if (target instanceof HTMLDetailsElement) target.open = true;
      const field = (selector && target.querySelector<HTMLElement>(selector)) ||
        (target instanceof HTMLDetailsElement ? target.querySelector('summary') : target);
      field?.focus({ preventScroll: true });
      (selector && field ? field : target).scrollIntoView({ block: selector ? 'center' : 'start' });
    });
  }

  function switchSection(id: ProfileSection) {
    setSection(id);
    setMessage('');
    if (id === 'links' && !document.getElementById('links')) return addField('socialLinks');
    if (id === 'questions' && !document.getElementById('questions')) return addField('questions');
    openBlock(id, id === 'identity' ? '#profile-name' : undefined);
  }

  function answerPrompt(tab: ProfileSection, selector: string) {
    setSection(tab);
    setReview(false);
    setError('');
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLElement>(selector);
      const block = field?.closest('details');
      if (block) block.open = true;
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'nearest' });
    });
  }

  const prompts = draftOrigin === 'ai' && panel && [
    !panel.subtitle && { question: 'How would you describe your role in one line?', open: () => addField('subtitle') },
    facts.length < 2 && { question: 'Which fact about your work should stand out?', open: () => addField('facts') },
    !defaults.socialLinks.length && { question: 'Which public social profile should we link?', open: () => addField('socialLinks') },
    gallery.length > 0 && !panel.photoCredit && { question: 'Who should get photo credit?', open: () => addField('photoCredit') },
    !panel.questions?.length && { question: 'What do people often ask about your work?', open: () => addField('questions') },
    !panel.relatedSearches?.length && defaults.relatedSearches.length < 6 &&
      { question: 'What related topic should visitors explore?', open: () => addField('relatedSearches') },
    profile.results.length < MAX_RESULTS && !profile.results.some(item => item.category === 'news') &&
      { question: 'Is there a published news story about you?', open: () => addField('news') },
  ].filter(item => !!item);

  function resultFields(result: Result, index: number) {
    const title = <InlineText id={'title-' + index} label="Title" limit={100}
      placeholder="Page or project title" value={result.title} change={text => setResult(index, 'title', text)} />;
    const address = <TextInput id={'url-' + index} aria-label="Page URL" required maxLength={180} placeholder="example.com"
      autoCapitalize="none" spellCheck={false} value={result.displayUrl} change={text => setResult(index, 'displayUrl', text)} />;
    const snippet = <InlineText id={'snippet-' + index} label="Snippet" multiline limit={320}
      placeholder="Describe the page in a sentence" value={result.snippet} change={text => setResult(index, 'snippet', text)} />;

    return <div className="card-copy" onClick={event => {
      const node = event.target as HTMLElement;
      if (node.closest('.result-thumbnail')) editResult(index, 'thumbnail', true);
      if (node.closest('.result-source')) document.getElementById('url-' + index)?.focus();
    }}>
      {result.thumbnail !== undefined && pictures[result.thumbnail] &&
        <img className="result-thumbnail" src={pictures[result.thumbnail]} alt=""/>}
      <ResultSource displayUrl={result.displayUrl} addressField={address} />
      <h3 className="result-title">{title}</h3>
      {snippet}
    </div>;
  }

  function resultOptions(result: Result, index: number) {
    return <>
      <div className="editor-pair extra-fields">
        <label>Category<select value={result.category ?? ''} onChange={event => {
          setResult(index, 'category', event.target.value);
          // Regrouping a story or news card can move it into another list.
          requestAnimationFrame(() => document.querySelector<HTMLSelectElement>('#options-' + index + ' select')?.focus());
        }}>
            <option value="">General</option>
            {Object.entries(RESULT_CATEGORIES).map(([category, label]) => <option key={category} value={category}>{label}</option>)}
        </select></label>
        <label>Date (optional)<input id={'date-' + index} type="date" max="9999-12-31" value={result.date ?? ''} onChange={event => setResult(index, 'date', event.target.value)} /></label>
      </div>
      <div className="editor-pair extra-fields">
        <label>Thumbnail
          <select id={'thumbnail-' + index} value={result.thumbnail ?? ''} disabled={!gallery.length}
            onChange={event => setResult(index, 'thumbnail', event.target.value === '' ? undefined : Number(event.target.value))}>
            <option value="">{gallery.length ? 'No thumbnail' : 'Add a photo in Photos'}</option>
            {gallery.map((_, i) => <option key={i} value={i}>Photo {i + 1}{i === 0 ? ' (main)' : ''}</option>)}
          </select>
        </label>
        <label className="option">
          <input id={'featured-' + index} type="checkbox" checked={!!result.featured} disabled={!result.featured && featuredCount >= 2}
            onChange={event => setResult(index, 'featured', event.target.checked || undefined)} />
          Feature at top ({featuredCount}/2)
        </label>
      </div>
    </>;
  }

  function resultControls(index: number) {
    return <>
      <button type="button" aria-label="Move result up" disabled={index === 0} onClick={() => moveResult(index, index - 1)}><ArrowUp size={16}/></button>
      <button type="button" aria-label="Move result down" disabled={index === profile.results.length - 1} onClick={() => moveResult(index, index + 1)}><ArrowDown size={16}/></button>
      <button type="button" aria-label="Remove result" onClick={() => {
        setDraftNotice('');
        setProfile({ ...profile, results: profile.results.filter((_, i) => i !== index) });
        setActive(-1);
        setFilter('');
      }}><Trash2 size={16}/></button>
    </>;
  }

  const resultTools = <>
    <div className="result-tools">
      <h2>Search results</h2>
      {profile.results.length > 1 && <label className="result-filter"><Search size={15}/>
        <input type="search" placeholder="Filter results" aria-label="Filter search results"
          value={filter} onKeyDown={event => {
            if (event.key === 'Escape') setFilter('');
          }} onChange={event => { setFilter(event.target.value); setActive(-1); }}/></label>}
      <button id="add-result" title={profile.results.length + " of " + MAX_RESULTS + " results"} type="button" disabled={profile.results.length >= MAX_RESULTS}
        onClick={() => addResult({ ...emptyResult })}><Plus size={16}/>Add result</button>
    </div>
    {!profile.results.length ? <p role="alert">Add at least one search result.</p> :
      !matching.some(Boolean) && active < 0 && <p role="status">No matching results. <button type="button" onClick={() => setFilter('')}>Clear filter</button></p>}
  </>;

  // Keep collapsed inputs mounted so review can validate and reveal any incomplete card.
  function inlineResult(index: number, content: ReactNode) {
    const result = profile.results[index];
    const open = active === index;
    const empty = !hasResultContent(result);
    return <div className="inline-result" data-group="results" data-position={index} hidden={!matching[index] && !open}>
      <BlockHandle group="results" label={'result ' + (index + 1)} index={index} count={profile.results.length}
        move={target => moveResult(index, target)}/>
      {!open && !empty && <>
        <button type="button" className="edit-card" aria-label={'Edit result ' + (index + 1)} onClick={() => editResult(index)}>
          <PenLine size={15}/>
        </button>
        <div className="card-display" onClick={event => {
          const node = event.target as HTMLElement;
          if (node.closest('button, [popover]')) return;
          event.preventDefault();
          if (node.closest('time')) return editResult(index, 'date', true);
          if (node.closest('.result-thumbnail')) return editResult(index, 'thumbnail', true);
          if (node.closest('.feature-label')) return editResult(index, 'featured', true);
          editResult(index, node.closest('.result-source') ? 'url' : node.closest('.result-snippet') ? 'snippet' : 'title');
        }}>{content}</div>
      </>}
      <div hidden={!open && !empty} className="inline-fields" onFocus={() => {
        setActive(index);
        setSection('results');
      }}>
        {resultFields(result, index)}
        <div className="inline-actions">
          <button type="button" aria-controls={'options-' + index} aria-expanded={optionsOpen === index}
            onClick={() => {
              setOptionsOpen(optionsOpen === index ? -1 : index);
              if (optionsOpen !== index) requestAnimationFrame(() =>
                document.getElementById('options-' + index)?.scrollIntoView({ block: 'nearest' }));
            }}>Options<ChevronDown size={15}/></button>
          {resultControls(index)}
          <button type="button" className="finish-result" disabled={empty} onClick={() => {
            setActive(-1);
            setFilter('');
            requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('[data-result-index="' + index + '"] .edit-card')?.focus());
          }}><Check size={15}/>Done</button>
        </div>
        <div id={'options-' + index} hidden={optionsOpen !== index}>{resultOptions(result, index)}</div>
      </div>
    </div>;
  }

  function creditField(value: string) {
    setPanel('photoCredit', value);
  }
  const photoFields = <>
    {photoControls}
    {!pictures.length && panel?.photoCredit !== undefined && <label>Photo credit
      <input id="photo-credit" value={panel.photoCredit} maxLength={80} placeholder="Photographer or source"
        onChange={event => creditField(event.target.value)} />
    </label>}
  </>;

  function block(id: string, label: string, fields: ReactNode, icon: ReactNode = <PenLine size={14}/>) {
    const navigationId = id === 'keywords' ? 'identity' : id;
    return <details className="preview-block" id={id} key={id} onToggle={event => {
      const tab = profileTabs.find(item => item.id === navigationId);
      if (event.currentTarget.open && tab) setSection(tab.id);
    }}>
      <summary>{icon}{label}<ChevronDown size={13}/></summary>
      <div className="block-fields">
        {fields}
        <button type="button" className="finish-block" onClick={event => {
          const details = event.currentTarget.closest('details')!;
          details.open = false;
          details.querySelector('summary')?.focus();
        }}><Check size={15}/>Done</button>
      </div>
    </details>;
  }

  const listProps = { defaults, panel, update: setPanel };
  const previewEditor = {
    heading: <>
      <h2><InlineText id="panel-title" label={panel ? 'Panel title' : 'Profile name'}
        value={panel?.title ?? name} limit={panel ? 100 : MAX_NAME_LENGTH} placeholder="Profile name"
        change={text => panel ? setPanel('title', text) : changeName(text)}/></h2>
      {panel?.subtitle !== undefined && <p><InlineText id="profile-subtitle" label="Subtitle" optional
        value={panel.subtitle} limit={100} change={text => setPanel('subtitle', text)} /></p>}
    </>,
    about: (website?: URL) => panel && <AboutFields panel={panel} website={website} update={setPanel} hide={hidePanel}/>,
    questions: <PanelFields field="questions" {...listProps}/>,
    links: panel && <PanelFields field="socialLinks" {...listProps}/>,
    related: !!(name.trim() || panel?.relatedSearches?.length) && <PanelFields field="relatedSearches" {...listProps}/>,
    highlights: {
      result: setResult,
      fact: (index: number, key: 'value' | 'label', text: string) =>
        setPanel('facts', facts.map((item, i) => i === index ? { ...item, [key]: text } : item)),
      photo: (index: number) => document.querySelector<HTMLInputElement>('[aria-label="Replace photo ' + (index + 1) + '"]')?.click(),
      thumbnail: (index: number, value: number) => setResult(index, 'thumbnail', value),
      credit: creditField,
    },
  };

  const keywordControl = block('keywords', aliases.length ? aliases.join(', ') : 'Add keywords', tagsField, <Tags size={16}/>);
  const locked = busy || processing || assisting;
  const navigation = building && <div className="desk-navigation" inert={busy || assisting || processing}>
      {!editing && <>
        <h2>Start with</h2>
        <CreationOptions mode={mode} disabled={busy || assisting || processing} select={next => {
          setMode(next);
          setImportError('');
          setError('');
          const url = new URL(location.href);
          url.searchParams.set('mode', next);
          url.searchParams.delete('template');
          history.replaceState(history.state, '', url);
        }} />
      </>}
      {manual && <>
        <h2>On this page</h2>
        <ProfileTabs active={section} select={switchSection} counts={{
          results: profile.results.filter(hasResultContent).length,
          photo: gallery.length,
          questions: panel?.hiddenSections?.includes('questions') ? 0 : defaults.questions.length,
        }}/>
      </>}
      {!editing && examplePhotos && <>
        <h2>Templates</h2>
        <ExampleActions photo={examplePhotos[0]} useTemplate={() => {
          if ((name || source || keywords.length || tagText || hiddenPanel.current || suggestions.length || populated || gallery.length) &&
              !window.confirm('Replace your current work with the Maple Quill example?')) return;
          setSection('identity');
          void loadExample(examplePhotos);
        }}/>
      </>}
    </div>;
  const canExport = populated && query;
  const canResume = !editing && loaded && !link && savedDraft !== undefined;
  const offerResume = canResume && !(name || populated || source || gallery.length || keywords.length || tagText);
  const toolbar = <div className="desk-intro">
    {admin && <button type="button" disabled={busy || processing} onClick={admin.back}>
      <ArrowLeft size={15}/>Profiles</button>}
    <h1 ref={heading} tabIndex={-1}>
      {building && <><FileText size={16}/><span>Profiles</span><span className="slash">/</span></>}
      <strong>{building && manual && name.trim() ? name.trim() : title}</strong>
    </h1>
    <div className="draft-controls">
      {building && manual && <AddFields add={addField} panel={panel} disabled={locked} counts={{
        photo: gallery.length, result: profile.results.length, featured: featuredCount,
        facts: facts.length, questions: defaults.questions.length, socialLinks: defaults.socialLinks.length,
        relatedSearches: defaults.relatedSearches.length,
      }}/>}
      {offerResume ? <button type="button" className="outline-action" onClick={resumeDraft}
        disabled={busy || processing || assisting} title={savedDraft || 'Untitled'}>Resume draft</button> :
        !editing && loaded && !link && mode !== 'import' &&
        <button type="button" className="outline-action" aria-label="Save draft" onClick={saveDraft}
          disabled={busy || processing || assisting}><Save size={15}/>Save draft</button>}
      {building && manual && <>
        {editing && <button type="submit" form="profile-form" disabled={locked}><Eye size={16}/>Preview</button>}
        <button type="submit" form="profile-form" className="solid" aria-label={editing ? undefined : 'Review & publish'} value={editing ? 'save' : 'review'} disabled={locked}>
          {editing ? busy ? 'Saving…' : 'Save changes' : <>Review<span> & publish</span></>}
        </button>
      </>}
      {!offerResume && (canResume || canExport || edit) && <>
        <button type="button" popoverTarget="draft-menu" title="More actions" aria-label="More actions"><Ellipsis size={18}/></button>
        <div id="draft-menu" popover="auto" onClick={event => {
          if ((event.target as Element).closest('button')) event.currentTarget.hidePopover();
        }}>
          {edit && <a href={publicUrl} target="_blank" rel="noopener noreferrer">View search</a>}
          {canResume && <button type="button" onClick={resumeDraft}
            disabled={busy || processing || assisting} title={savedDraft || 'Untitled'}>Resume draft</button>}
          {canExport && <button type="button" onClick={exportFile}
            title="Download profile text without photos, keywords or private link"><Download size={15}/>Export JSON</button>}
        </div>
      </>}
    </div>
  </div>;
  return <ProfileDashboard editing={editing} published={!!link} review={review} toolbar={toolbar} navigation={navigation}>
      {draftNotice && !link && <span className="draft-notice" role="status">{draftNotice}</span>}
      {importError && <p role="alert">{importError}</p>}
      {!loaded ? <p role="status">Loading…</p> : link ? <section className="published-profile">
        <h2><CircleCheck size={18}/>{name.trim()} is live</h2>
        <p>Anyone can find this profile on Googule. {gallery.length > 0 && 'Your photos are public.'}</p>
        <div className="editor-actions">
          <a className="solid" href={publicUrl} target="_blank" rel="noopener noreferrer">Open search page <ArrowRight size={16}/></a>
          <button onClick={async () => setMessage(await copyText(location.origin + publicUrl))}><Copy size={16}/>Copy search link</button>
        </div>
        <h2><LockKeyhole size={16}/>Private edit link</h2>
        <p>Keep this link somewhere safe. Anyone who has it can change your profile.</p>
        <input aria-label="Private edit link" id="private-link" readOnly value={link} onFocus={event => event.currentTarget.select()} />
        <div className="editor-actions">
          <button onClick={async () => setMessage(await copyText(link))}><Copy size={16}/>Copy edit link</button>
          <a href={link}>Edit profile <ArrowRight size={16}/></a>
        </div>
        <p role="status">{message}</p>
      </section> : editing && !edit ? <p role="alert">{error}</p> : <form id="profile-form" noValidate onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement &&
            ['text', 'search'].includes(event.target.type)) event.preventDefault();
        if (event.key === 'Escape' && event.target instanceof HTMLElement) {
          const details = event.target.closest('details.preview-block');
          if (details instanceof HTMLDetailsElement) {
            details.open = false;
            details.querySelector('summary')?.focus();
          } else if (event.target.closest('.inline-fields')) {
            setActive(-1);
            setOptionsOpen(-1);
          }
        }
      }} inert={busy || processing || assisting} aria-busy={busy || processing || assisting} onSubmit={save} onChange={() => {
        if (message) setMessage('');
        if (draftNotice) setDraftNotice('');
        if (importError) setImportError('');
        if (error) setError('');
      }}>
        {oversized && !review && <p role="alert">Profile exceeds 12 KiB. Shorten the text or remove results before publishing.</p>}
        {review ? <section className="profile-review">
          <div className="review-query"><Search size={18}/>{name.trim()}</div>
          {!!aliases.length && <p>Keywords · {aliases.join(', ')}</p>}
          {(gallery.length > 0 || (publishPhoto && !removal)) && <p>Photos will be public when you {editing ? 'save' : 'publish'}.</p>}
          <h2 className="review-preview-title"><Eye size={16}/>Search preview</h2>
          <ProfileReview profile={profile} pictures={pictures} name={name.trim()} />
          {!editing && <div id="verification" tabIndex={-1}>
            <Challenge key={attempt} action="create" onToken={setChallenge} />
          </div>}
          <div className="editor-actions">
            {error && <p role="alert">{error}</p>}
            <div id="publish-help" role="status">
              {blocker && <>{blocker.text} {blocker.target &&
                <button type="button" onClick={fixBlocker}>{blocker.action}</button>}</>}
            </div>
            <button type="button" disabled={busy || processing} onClick={() => { setReview(false); setError(''); }}>
              <PenLine size={16}/>Back to editor
            </button>
            <button type="submit" className="solid" aria-describedby="publish-help" disabled={!canSave}>
              {busy ? 'Saving…' : editing ? 'Save changes' : 'Publish profile'} <Check size={16}/>
            </button>
          </div>
        </section> : <>
          {mode === 'ai' && <section className="identity">
            <div className="section-caption"><h2>Draft with Googule AI</h2><p>Generate your About section, stories and featured cards from a bio or portfolio.</p></div>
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
            <section id="identity" aria-label="Profile">
              <button className="page-icon" type="button" aria-label="Manage profile photos" title="Manage profile photos"
                onClick={() => switchSection('photo')}>
                {pictures.length ? <img src={pictures[0]} alt=""/> :
                  <svg width="62" height="58" viewBox="0 0 62 58" fill="none" aria-hidden="true">
                    <rect x="9" y="8" width="46" height="36" rx="6" transform="rotate(-9 32 26)" fill="#b5d9fa" stroke="currentColor" strokeWidth="2"/>
                    <rect x="5" y="15" width="48" height="36" rx="6" fill="var(--white)" stroke="currentColor" strokeWidth="2.2"/>
                    <circle cx="20" cy="29" r="4.7" fill="#97c9fa" stroke="currentColor" strokeWidth="1.9"/>
                    <path d="M11 42c1-9 17-9 18 0Z" fill="#97c9fa" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round"/>
                    <path d="M34 28h12m-12 6h8m13 1v14m-7-7h14" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round"/>
                    <circle cx="52" cy="43" r="9" fill="#3091e6" stroke="var(--white)" strokeWidth="2"/>
                    <path d="M52 39v8m-4-4h8" stroke="white" strokeWidth="1.9" strokeLinecap="round"/>
                  </svg>}
                <Camera size={17}/>
              </button>
              {nameField}
              <div className="properties">
                {keywordControl}
                {block('photo', gallery.length ? 'Photos (' + gallery.length + ')' : 'Add photos', photoFields, <ImageIcon size={16}/>)}
                {!panel && <button id="panel" type="button" onClick={() => addField('description')}>
                  <NotebookText size={16}/>{hiddenPanel.current ? 'Restore About' : 'Add About'}
                </button>}
              </div>
              {draftOrigin === 'ai' && (() => {
                const sample = demoProfiles[sampleName];
                const counts = [
                  ['results', profile.results.filter(hasResultContent).length, sample.results.length],
                  ['featured cards', profile.results.filter(result => result.featured && hasResultContent(result)).length, sample.results.filter(result => result.featured).length],
                  ['facts', panel?.facts?.filter(fact => fact.label.trim() && fact.value.trim()).length ?? 0, sample.panel?.facts?.length ?? 0],
                  ['answered questions', panel?.questions?.filter(item => item.question.trim() && item.answer.trim()).length ?? 0, sample.panel?.questions?.length ?? 0],
                  ['related searches', panel?.relatedSearches?.filter(term => term.trim()).length ?? 0, sample.panel?.relatedSearches?.length ?? 0],
                  ['photos', gallery.length, MAX_PHOTOS],
                  ['published news links', profile.results.filter(result => result.category === 'news' && hasResultContent(result)).length, sample.results.filter(result => result.category === 'news').length],
                ] as const;
                const actions = [
                  ['Add result', () => addField('result'), profile.results.length >= MAX_RESULTS],
                  ['Add featured card', () => addField('featured'), featuredCount >= 2],
                  ['Add fact', () => addField('facts'), facts.length >= 10],
                  ['Add question and answer', () => addField('questions'), defaults.questions.length >= 6],
                  ['Add related search', () => addField('relatedSearches'), defaults.relatedSearches.length >= 6],
                  ['Upload or choose photos', () => switchSection('photo'), false],
                  ['Add published news link', () => addField('news'), profile.results.length >= MAX_RESULTS],
                ] as const;
                const gaps = counts.flatMap(([label, count, target], index) =>
                  count < target ? [{ label, count, target, action: actions[index] }] : []);
                return gaps.length > 0 && <section className="draft-gaps" aria-label="Complete your AI draft">
                  <p>Add the missing material to match Maple Quill.</p>
                  {gaps.map(({ label, count, target, action: [title, open, full] }) =>
                    <button type="button" key={label} onClick={full ? () => switchSection(
                      label === 'facts' ? 'panel' : label === 'answered questions' ? 'questions' :
                        label === 'related searches' ? 'links' : 'results') : open} disabled={locked}>
                      {full ? 'Review ' + label : title} ({count}/{target})
                    </button>)}
                </section>;
              })()}
              {prompts && prompts.length > 0 && <details className="draft-prompts">
                <summary>Suggested additions ({prompts.length}) <small>Optional</small><ChevronDown size={16}/></summary>
                {prompts.map(item => <button type="button" key={item.question} onClick={item.open} disabled={busy || processing}>
                  {item.question}<ArrowRight size={16}/>
                </button>)}
              </details>}
              {linkedSources.length > 0 && <details className="optional-fields">
                <summary>Related pages read ({linkedSources.length})<ChevronDown size={15}/></summary>
                {linkedSources.map(url => <p key={url}><a href={url} rel="noopener noreferrer" target="_blank">{url}</a></p>)}
              </details>}
              {draftOrigin === 'ai' && suggestions.some(item => !gallery.includes(item.base64)) && gallery.length < MAX_PHOTOS &&
                <button type="button" onClick={() => switchSection('photo')}>Choose suggested photos<ArrowRight size={15}/></button>}
            </section>
            <section className="create-results" id="results" tabIndex={-1} aria-label="Search results">
              {resultTools}
              <div className="search-main profile-preview" onFocus={event => {
                const area = event.target.closest('.editable-section')?.id;
                if (area === 'questions' || area === 'panel') setSection(area);
                else if (area === 'links' || area === 'related') setSection('links');
              }} data-filtering={!!filter.trim() || undefined}>
                <ProfileResults preview profile={profile} pictures={pictures} name={name.trim()} renderResult={inlineResult} editor={previewEditor} />
              </div>
              {playfulMenu}
            </section>
            {error && <p className="save-error" role="alert">{error}</p>}
            <p className="save-notice" role="status">{!draftNotice && message}</p>
          </>}
        </>}
      </form>}
  </ProfileDashboard>;
}

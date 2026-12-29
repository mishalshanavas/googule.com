import { PenLine, ArrowUpRight, ChevronLeft, ChevronRight, Expand, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { canHighlight, resultDestination, socialProfile, type Profile, type Result } from '../../../packages/shared/profile';
import { InlineText } from './inline-text';
import { resultSite } from './results';

function PhotoMosaic({ pictures, label, credit, count, edit }: { edit?: HighlightActions; pictures: string[]; count: number; label: string; credit?: string }) {
  const viewer = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const step = (offset: number) => setIndex(current => (current + offset + pictures.length) % pictures.length);
  return <div className="photo-mosaic" data-count={count}>
    {pictures.slice(0, count).map((src, i) => <button key={i} type="button" aria-label={(edit ? 'Edit photo ' : 'Show photo ') + (i + 1)}
      onClick={() => { if (edit) return edit.photo(i); setIndex(i); viewer.current?.showModal(); }}>
      <img src={src} alt={label + ', photo ' + (i + 1)} />
      {i === 0 && !edit && credit && <span className="photo-credit">{credit}</span>}
      {i === count - 1 && pictures.length > count && <span className="more-photos">+{pictures.length - count}</span>}
      {i === 0 && (edit ? <PenLine size={16}/> : <Expand size={16} aria-hidden="true" />)}
    </button>)}
    {edit && credit !== undefined && <span className="photo-credit">
      <InlineText id="photo-credit" label="Photo credit" limit={80} value={credit} change={edit.credit} optional/>
    </span>}
    <dialog className="photo-viewer" ref={viewer} aria-label={label} onKeyDown={event => {
      if (event.key === 'ArrowLeft') step(-1);
      if (event.key === 'ArrowRight') step(1);
    }}>
      <img src={pictures[index] ?? pictures[0]} alt={label} />
      <div>
        {pictures.length > 1 && <>
          <button type="button" aria-label="Previous photo" onClick={() => step(-1)}><ChevronLeft /></button>
          <span aria-live="polite">{index + 1} / {pictures.length}</span>
          <button type="button" aria-label="Next photo" onClick={() => step(1)}><ChevronRight /></button>
        </>}
        <button type="button" aria-label="Close photos" onClick={() => viewer.current?.close()}><X /></button>
      </div>
    </dialog>
  </div>;
}

function FeaturedResult({ result, pictures, edit, index }: {
  result: Result; pictures: string[]; edit?: HighlightActions; index: number;
}) {
  const site = resultSite(result.displayUrl);
  const icon = result.favicon ?? site?.favicon;
  const href = result.url ?? resultDestination(result.displayUrl)?.href;
  const source = site?.name ?? result.displayUrl.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
  const thumbnail = result.thumbnail === undefined ? undefined : pictures[result.thumbnail];
  const sourceLabel = source === 'profile.example' ? 'Profile notes' : source;
  const content = <>
    {thumbnail && <img className="featured-image" src={thumbnail} alt="" />}
    {edit && thumbnail && <select className="highlight-photo" aria-label={'Highlight ' + (index + 1) + ' thumbnail'}
      value={result.thumbnail} onChange={event => edit.thumbnail(index, Number(event.target.value))}>
      {pictures.map((_, i) => <option key={i} value={i}>Photo {i + 1}</option>)}
    </select>}
    <small>
      {icon && <img src={icon} alt="" width={18} height={18} referrerPolicy="no-referrer" />}
      {edit ? <InlineText label={'Highlight ' + (index + 1) + ' URL'} display={sourceLabel} address optional
        value={result.displayUrl} limit={180} change={text => edit.result(index, 'displayUrl', text)}/> : <span>{sourceLabel}</span>}
      {href && !edit && <ArrowUpRight size={16} aria-hidden="true" />}
    </small>
    <strong>{edit ? <InlineText label={'Highlight ' + (index + 1) + ' title'} limit={100} optional
      value={result.title} change={text => edit.result(index, 'title', text)}/> : result.title}</strong>
    {(edit || result.snippet !== result.title) && <p>{edit ? <InlineText label={'Highlight ' + (index + 1) + ' snippet'}
      limit={320} multiline optional value={result.snippet} change={text => edit.result(index, 'snippet', text)}/> : result.snippet}</p>}
  </>;
  if (edit) return <div className="featured-result">{content}</div>;
  return href ? <a className="featured-result" href={href} target="_blank" rel="noopener noreferrer">{content}</a>
    : <div className="featured-result">{content}</div>;
}

export type HighlightActions = {
  result: (index: number, key: 'title' | 'snippet' | 'displayUrl', value: string) => void;
  fact: (index: number, key: 'label' | 'value', value: string) => void;
  photo: (index: number) => void;
  thumbnail: (index: number, value: number) => void;
  credit: (value: string) => void;
};

export function ProfileHighlights({ profile, pictures, label, edit }: {
  profile: Profile; pictures: string[]; label: string; edit?: HighlightActions;
}) {
  const facts = profile.panel?.facts?.slice(0, 2) ?? [];
  const pinned = profile.results.filter(result => result.featured);
  if (!pictures.length && !facts.length && !pinned.length) return null;
  const [first, second] = pinned.length ? pinned : profile.results.slice(1).filter(canHighlight);
  // Use the fourth gallery photo for the automatic highlight when no cards were pinned.
  const lead = !pinned.length && first && first.thumbnail === undefined && pictures.length === 4
    ? { ...first, thumbnail: 3 } : first;
  const count = pictures.length === 4 && lead?.thumbnail === 3 ? 3 : pictures.length;
  return <div className="profile-highlights" data-pinned={pinned.length > 0 || undefined}>
    {pictures.length > 0 && <PhotoMosaic edit={edit} pictures={pictures} count={count} label={label} credit={profile.panel?.photoCredit} />}
    {lead && <FeaturedResult pictures={pictures} result={lead}
      edit={edit} index={profile.results.indexOf(first)} />}
    {(facts.length > 0 || second) && <div className="profile-highlights-end">
      {facts.length > 0 && <dl>{facts.map(({ label, value }, i) =>
        <div key={i} title={value}>
          <dt>{edit ? <InlineText label={'Highlight fact ' + (i + 1) + ' label'} limit={60} value={label} optional
            placeholder="Fact name" change={text => edit.fact(i, 'label', text)}/> : label}</dt>
          <dd>{edit ? <InlineText label={'Highlight fact ' + (i + 1) + ' value'} limit={180} value={value} optional
            placeholder="Details" change={text => edit.fact(i, 'value', text)}/> : value}</dd>
        </div>)}</dl>}
      {second && <FeaturedResult pictures={pictures} result={second}
        edit={edit} index={profile.results.indexOf(second)} />}
    </div>}
  </div>;
}

export function profileAccounts(profile: Profile) {
  const links = new Map<string, string>();
  const addresses = profile.panel?.socialLinks?.length
    ? profile.panel.socialLinks : profile.results.map(result => result.displayUrl);
  for (const address of addresses) {
    const link = socialProfile(address);
    if (link && !links.has(link.network)) links.set(link.network, link.href);
  }
  return links;
}

export function ProfileLinks({ profile }: { profile: Profile }) {
  const links = profileAccounts(profile);
  if (profile.panel?.hiddenSections?.includes('socialLinks') || !links.size) return null;
  return <section className="profile-links">
    <h2>Profiles</h2>
    <div>{Array.from(links, ([network, href]) =>
      <a key={network} href={href} target="_blank" rel="noopener noreferrer">
        {network}<ArrowUpRight size={15} aria-hidden="true" />
      </a>)}</div>
  </section>;
}

import { ArrowUpRight, ChevronLeft, ChevronRight, Expand, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { resultDestination, socialProfile, type Profile, type Result } from '../../../packages/shared/profile';
import { resultSite } from './results';

function PhotoMosaic({ pictures, label, credit, count }: { pictures: string[]; count: number; label: string; credit?: string }) {
  const viewer = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const step = (offset: number) => setIndex(current => (current + offset + pictures.length) % pictures.length);
  return <div className="photo-mosaic" data-count={count}>
    {pictures.slice(0, count).map((src, i) => <button key={i} type="button" aria-label={'Show photo ' + (i + 1)}
      onClick={() => { setIndex(i); viewer.current?.showModal(); }}>
      <img src={src} alt={label + ', photo ' + (i + 1)} />
      {i === 0 && credit && <span className="photo-credit">{credit}</span>}
      {i === count - 1 && pictures.length > count && <span className="more-photos">+{pictures.length - count}</span>}
      {i === 0 && <Expand size={16} aria-hidden="true" />}
    </button>)}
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

function FeaturedResult({ result, pictures }: { result: Result; pictures: string[] }) {
  const site = resultSite(result.displayUrl);
  const icon = result.favicon ?? site?.favicon;
  const href = result.url ?? resultDestination(result.displayUrl)?.href;
  const source = site?.name ?? result.displayUrl.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
  const thumbnail = result.thumbnail === undefined ? undefined : pictures[result.thumbnail];
  const content = <>
    {thumbnail && <img className="featured-image" src={thumbnail} alt="" />}
    <small>
      {icon && <img src={icon} alt="" width={18} height={18} referrerPolicy="no-referrer" />}
      <span>{source}</span>
      {href && <ArrowUpRight size={16} aria-hidden="true" />}
    </small>
    <strong>{result.title}</strong>
    {result.snippet !== result.title && <p>{result.snippet}</p>}
  </>;
  return href ? <a className="featured-result" href={href} target="_blank" rel="noopener noreferrer">{content}</a>
    : <div className="featured-result">{content}</div>;
}

export function ProfileHighlights({ profile, pictures, label }: { profile: Profile; pictures: string[]; label: string }) {
  const facts = profile.panel?.facts?.slice(0, 2) ?? [];
  const pinned = profile.results.filter(result => result.featured);
  if (!pictures.length && !facts.length && !pinned.length) return null;
  const [first, second] = pinned.length ? pinned : profile.results.slice(1, 3);
  // Use the fourth gallery photo for the automatic highlight when no cards were pinned.
  const lead = !pinned.length && first && first.thumbnail === undefined && pictures.length === 4
    ? { ...first, thumbnail: 3 } : first;
  const count = pictures.length === 4 && lead?.thumbnail === 3 ? 3 : pictures.length;
  return <div className="profile-highlights" data-pinned={pinned.length > 0 || undefined}>
    {pictures.length > 0 && <PhotoMosaic pictures={pictures} count={count} label={label} credit={profile.panel?.photoCredit} />}
    {lead && <FeaturedResult pictures={pictures} result={lead} />}
    {(facts.length > 0 || second) && <div className="profile-highlights-end">
      {facts.length > 0 && <dl>{facts.map(({ label, value }, i) =>
        <div key={i} title={value}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      {second && <FeaturedResult pictures={pictures} result={second} />}
    </div>}
  </div>;
}

export function ProfileLinks({ profile }: { profile: Profile }) {
  const links = new Map<string, string>();
  const addresses = profile.panel?.socialLinks?.length
    ? profile.panel.socialLinks : profile.results.map(result => result.displayUrl);
  for (const address of addresses) {
    const link = socialProfile(address);
    if (link && !links.has(link.network)) links.set(link.network, link.href);
  }
  if (!links.size) return null;
  return <section className="profile-links">
    <h2>Profiles</h2>
    <div>{Array.from(links, ([network, href]) =>
      <a key={network} href={href} target="_blank" rel="noopener noreferrer">
        {network}<ArrowUpRight size={15} aria-hidden="true" />
      </a>)}</div>
  </section>;
}

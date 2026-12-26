'use client';

import { useRef, useState } from 'react';
import { MAX_NAME_LENGTH, normalizeName, searchPath } from '../../../packages/shared/profile';

export function Brand({ badge = false }: { badge?: boolean }) {
  return <div className="brand-lockup">
    <a className="wordmark" href="/" aria-label="Googule home">Googule<span aria-hidden="true">.</span></a>
    {badge && <span className="badge">Parody</span>}
  </div>;
}

export function SearchBox({ initial = '', home = false }: { initial?: string; home?: boolean }) {
  const [name, setName] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const hasName = !!normalizeName(name);
  return <form className={home ? 'home-form' : 'search-form'} action="/search" method="get" role="search"
    onSubmit={(event) => {
      event.preventDefault();
      if (hasName) window.location.assign(searchPath(name));
    }}>
    <div className="search-field">
      <span className="magnifier" aria-hidden="true" />
      <input ref={input} aria-label="Search a name" name="q" value={name} onChange={(event) => setName(event.target.value)} placeholder="Search a name"
        maxLength={MAX_NAME_LENGTH} required autoComplete="off" />
      {name && <button type="button" className="clear-search" aria-label="Clear search" onClick={() => {
        setName('');
        input.current?.focus();
      }}><span aria-hidden="true">×</span></button>}
      {!home && <button className="compact-submit">Search</button>}
    </div>
    {home && <div className="home-actions">
      <button className="primary">Googule Search</button>
      <button className="secondary" formAction="/create" onClick={(event) => {
        if (!event.currentTarget.form?.reportValidity()) return;
        event.preventDefault();
        if (hasName) window.location.assign('/create' + searchPath(name).slice('/search'.length));
      }}>I’m Feeling Famous</button>
    </div>}
  </form>;
}

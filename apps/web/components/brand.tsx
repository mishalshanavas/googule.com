'use client';

import { useState } from 'react';
import { MAX_NAME_LENGTH, searchPath } from '../../../packages/shared/profile';

export function Brand({ badge = false }: { badge?: boolean }) {
  return <div className="brand-lockup">
    <a className="wordmark" href="/" aria-label="Googule home">Googule<span aria-hidden="true">.</span></a>
    {badge && <span className="badge">Parody</span>}
  </div>;
}

export function SearchBox({ initial = '', home = false }: { initial?: string; home?: boolean }) {
  const [name, setName] = useState(initial);
  return <form className={home ? 'home-form' : 'search-form'} action="/search" method="get" role="search"
    onSubmit={(event) => {
      event.preventDefault();
      window.location.assign(searchPath(name));
    }}>
    <label className="search-field">
      <span className="magnifier" aria-hidden="true" />
      <span className="sr-only">Search a name</span>
      <input name="q" value={name} onChange={(event) => setName(event.target.value)} placeholder={home ? 'Enter a name' : 'Search a name'}
        maxLength={MAX_NAME_LENGTH} required autoComplete="off" />
      {!home && <button className="compact-submit" aria-label="Search">Search</button>}
    </label>
    {home && <div className="home-actions">
      <button className="primary">Googule Search</button>
      <button className="secondary" formAction="/create" onClick={(event) => {
        if (!event.currentTarget.form?.reportValidity()) return;
        event.preventDefault();
        window.location.assign('/create' + searchPath(name).slice('/search'.length));
      }}>I’m Feeling Famous</button>
    </div>}
  </form>;
}

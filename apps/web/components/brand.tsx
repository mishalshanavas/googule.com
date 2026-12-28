'use client';

import { useRef, useState } from 'react';
import { Search as SearchIcon, X } from 'lucide-react';
import { MAX_NAME_LENGTH, normalizeName, searchSubmissionPath } from '../../../packages/shared/profile';
import { MAX_QUERY_LENGTH, debateCommand } from '../../../packages/shared/debate';
import { DebatePublish } from './debate';
import { SearchInputTools } from './search-input-tools';

export function Brand({ size = 'header' }: { size?: 'home' | 'header' }) {
  return <a className={'wordmark wordmark-' + size} href="/" aria-label="Googule home">
    <span aria-hidden="true">G<span className="brand-coral">o</span><span className="brand-gold">o</span>g<span className="brand-accent">u</span>l<span className="brand-coral">e</span></span>
  </a>;
}

export function SearchBox({ initial = '', home = false, inputId, onAsk, askOpen = false }: {
  initial?: string; home?: boolean; inputId?: string; onAsk?: () => void; askOpen?: boolean;
}) {
  const [name, setName] = useState(initial);
  const [debate, setDebate] = useState<ReturnType<typeof debateCommand>>();
  const [inputError, setInputError] = useState('');
  const [chooseSide, setChooseSide] = useState('');
  function changeQuery(value: string) {
    setName(value);
    setInputError('');
    setChooseSide('');
  }
  const input = useRef<HTMLInputElement>(null);
  const hasName = !!normalizeName(name);
  return <>
    <form className={home ? 'home-form' : 'search-form'} action="/search" method="get" role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (debate) return;
        const command = debateCommand(name);
        const undecided = /^set\s*:\s*(.*)$/u.exec(normalizeName(name));
        if (!hasName) {
          setInputError('Enter a search phrase.');
        } else if (!command && undecided) {
          if (!undecided[1] || undecided[1].length > MAX_NAME_LENGTH) {
            setInputError('Enter a debate topic of up to 80 characters.');
          } else {
            setChooseSide(undecided[1]);
          }
        } else if (command) {
          if (!command.topic || command.topic.length > MAX_NAME_LENGTH) {
            setInputError('Enter a debate topic of up to 80 characters after the command.');
            return;
          }
          setDebate(command);
        } else if (normalizeName(name).length > MAX_QUERY_LENGTH) {
          setInputError('Enter a search phrase of up to 256 characters.');
        } else {
          window.location.assign(searchSubmissionPath(name));
        }
      }}>
      <div className="search-field" inert={!!debate}>
        <button className="search-submit" aria-label="Search"><SearchIcon size={20} aria-hidden="true" /></button>
        <input ref={input} id={inputId} aria-label="Search" name="q" value={name} onChange={(event) => changeQuery(event.target.value)}
          placeholder={home ? undefined : "Search Googule"} maxLength={MAX_QUERY_LENGTH} required autoComplete="off" enterKeyHint="search" />
        {name && <button type="button" className="clear-search" aria-label="Clear search" onClick={() => {
          changeQuery('');
          input.current?.focus();
        }}>
          <X size={19} strokeWidth={2.5} aria-hidden="true" />
        </button>}
        <SearchInputTools onAsk={onAsk}
          askOpen={askOpen} onText={(text) => {
          changeQuery(text);
          input.current?.focus();
        }} />
      </div>
      {home && !debate && !chooseSide && <div className="home-actions">
        <button className="home-btn">Googule Search</button>
        <button className="home-btn" type="button" onClick={() => {
          const topic = name.trim().replace(/^set\s*:\s*(?:(?:yes|no)(?:\s+|$))?/i, '');
          changeQuery('set: ' + topic);
          if (topic && topic.length <= MAX_NAME_LENGTH) setChooseSide(topic);
          input.current?.focus();
        }}>Start a debate</button>
      </div>}
    </form>
    {inputError && <p className="error search-input-error" role="alert">{inputError}</p>}
    {chooseSide && !debate && <section className="search-overview debate-publish">
      <h2 className="overview-query">Which side of “{chooseSide}” do you want to argue?</h2>
      <div className="actions">
        <button className="primary" onClick={() => setDebate({ topic: chooseSide, side: 'yes' })}>For</button>
        <button className="secondary" onClick={() => setDebate({ topic: chooseSide, side: 'no' })}>Against</button>
      </div>
    </section>}
    {debate && <DebatePublish {...debate} onCancel={() => { setDebate(undefined); input.current?.focus(); }} />}
  </>;
}

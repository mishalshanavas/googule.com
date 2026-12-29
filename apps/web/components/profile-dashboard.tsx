'use client';

import { useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, CircleCheck, CircleHelp, Search, Sparkles, X } from 'lucide-react';
import { Brand } from './brand';
import { creationMethods, type CreationMode } from './creation-methods';
import { demoProfiles, sampleName, sampleSearch } from '../../../packages/shared/demo-profiles';

const methods = [
  { ...creationMethods[1], short: 'Manual', hint: 'Start from scratch' },
  { ...creationMethods[0], short: 'AI', hint: 'Start with a link or bio', icon: Sparkles },
  { ...creationMethods[2], short: 'Import', hint: 'Open a saved profile' },
];

export function CreationOptions({ mode, disabled, select }: {
  mode: CreationMode; disabled: boolean; select: (mode: CreationMode) => void;
}) {
  return <nav className="creation-options" aria-label="Creation method">
    {methods.map(({ id, label, short, hint, icon: Icon }) => <button type="button" key={id}
      aria-label={label} aria-pressed={mode === id} disabled={disabled} onClick={() => select(id)}>
      <Icon size={21}/><span>{label}<small>{hint}</small></span><b>{short}</b>
      {mode === id && <CircleCheck size={18}/>}
    </button>)}
  </nav>;
}

export function ExamplePreview({ pictures, useTemplate }: { pictures: string[]; useTemplate: () => void }) {
  const { panel, results } = demoProfiles[sampleName];
  return <div className="sample-preview">
    <div className="sample-heading"><div><h3>{sampleName}</h3><p>{panel?.subtitle}</p></div>
      <a href={sampleSearch} target="_blank" rel="noopener noreferrer" aria-label="Open example search"><ArrowUpRight size={19}/></a>
    </div>
    <div className="sample-photos">
      {[0, 2, 3].map(index => <img key={index} src={pictures[index]} alt=""/>)}
    </div>
    <h3>{results[0].title}</h3>
    <p>{results[0].snippet}</p>
    <button className="outline-action" type="button" onClick={useTemplate}>Use this template</button>
  </div>;
}

export function ProfileDashboard({ children, canCreate }: { children: ReactNode; canCreate: boolean }) {
  const [help, setHelp] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function closeHelp() {
    setHelp(false);
    trigger.current?.focus();
  }
  return <div className="profile-editor" onKeyDown={event => {
    if (help && event.key === 'Escape') closeHelp();
  }}>
    <header className="desk-bar">
      <div className="desk-brand"><Brand/><span>Profile editor</span></div>
      {canCreate && <a href="/create">Create profile</a>}
      <a href="/"><Search size={17}/>Search</a>
      <button ref={trigger} className="desk-help-toggle" type="button" aria-expanded={help} onClick={() => {
        setHelp(!help);
        window.scrollTo(0, 0);
      }}><CircleHelp size={17}/>Help</button>
    </header>
    <main>
      {help && <section className="desk-help"><button type="button" aria-label="Close help" onClick={closeHelp}><X size={18}/></button>
        <h2>How profiles work</h2>
        <p>Choose a name and add at least one search result. Photos, keywords and About details are optional.
          Save a draft in this browser to finish later. Review your profile before publishing, then keep the private edit link for future changes.</p>
      </section>}
      {children}
    </main>
  </div>;
}

'use client';

import { useState, type ReactNode } from 'react';
import { Menu, PanelLeftClose, X } from 'lucide-react';
import { Brand } from './brand';

type Mode = 'ai' | 'manual' | 'agent';
const methods = [
  { id: 'ai', label: 'Googule AI' },
  { id: 'manual', label: 'Write manually' },
  { id: 'agent', label: 'Your agent' },
] as const;
const sections = [
  { id: 'identity', label: 'Name and keywords' },
  { id: 'results', label: 'Search results' },
  { id: 'photo', label: 'Profile photo' },
  { id: 'panel', label: 'Knowledge panel' },
] as const;

export function ProfileDashboard({ editing, mode, locked, review, published, disabled, select, importFile, children }: {
  editing: boolean; mode: Mode; locked: boolean; review: boolean; published: boolean; disabled: boolean;
  select: (mode: Mode) => void; importFile: (file: File) => void; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [help, setHelp] = useState(false);
  const editor = !locked && !review && !published && mode === 'manual';
  return <div className={'profile-editor' + (open ? ' menu-open' : '') + (collapsed ? ' collapsed' : '')}
    onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); setHelp(false); } }}>
    <header className="desk-bar">
      <button type="button" className="mobile-menu" aria-label="Toggle navigation" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? <X size={18}/> : <Menu size={18}/>}</button>
      <Brand />
      <div className="desk-path">Profile editor</div>
      <button type="button" onClick={() => setHelp(!help)} aria-expanded={help}>Help</button>
      <a href="/">Back to search</a>
    </header>
    {open && <button className="desk-overlay" onClick={() => setOpen(false)} aria-label="Close navigation"/>}
    <aside className="desk-side" aria-label="Profile navigation">
      {editing || published ? <a href="/create">Create another profile</a> :
        <div role="group" aria-label="Creation method">
          <p>Create profile</p>
          {methods.map(({id, label}) => <button key={id} type="button" aria-pressed={!review && mode === id}
            disabled={disabled} onClick={() => { select(id); setOpen(false); }}>
            {label}
          </button>)}
          <label className="import-file">Import JSON
            <input className="sr-only" type="file" accept=".json,application/json" disabled={disabled}
              onChange={event => {
                const file = event.target.files?.[0];
                if (file) { setOpen(false); importFile(file); }
                event.target.value = '';
              }} />
          </label>
        </div>}
      {editor && <div className="side-sections">
        <p>Profile settings</p>
        {sections.map(({id, label}) => <button key={id} type="button"
          onClick={() => {
            const node = document.getElementById(id);
            if (node instanceof HTMLDetailsElement) node.open = true;
            node?.scrollIntoView({ block: 'start' });
            setOpen(false);
          }}>{label}</button>)}
      </div>}
      <button type="button" className="collapse-menu" aria-label="Collapse sidebar" onClick={() => setCollapsed(true)}>
        <PanelLeftClose size={16}/>Collapse sidebar
      </button>
    </aside>
    {collapsed && <button type="button" className="expand-menu" aria-label="Expand sidebar" onClick={() => setCollapsed(false)}><Menu size={18}/></button>}
    <main>
      {help && <section className="desk-help"><button type="button" aria-label="Close help" onClick={() => setHelp(false)}><X size={16}/></button>
        <h2>How profiles work</h2>
        <p>Start with a public portfolio, write the results yourself or import a draft. Review the public details before publishing. Save your private edit link to make changes later. Photos appear in search as soon as you save them.</p>
      </section>}
      {children}
    </main>
  </div>;
}

'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, CircleHelp, FileUp, Menu, PanelLeftClose, PanelLeftOpen, Search, UserPlus, X } from 'lucide-react';
import { Brand } from './brand';
import { creationMethods, type CreationMode } from './creation-methods';

export function ProfileDashboard({ editing, mode, review, published, disabled, select, importFile, children }: {
  editing: boolean; mode: CreationMode; review: boolean; published: boolean; disabled: boolean;
  select: (mode: CreationMode) => void; importFile: (file: File) => void; children: ReactNode;
}) {
  const [help, setHelp] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(editing);
  const menuButton = useRef<HTMLButtonElement>(null);
  const creating = !editing && !published;
  const current = published ? 'Published' : review ? 'Review' : editing ? 'Edit profile'
    : creationMethods.find(item => item.id === mode)?.label;

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 901px)');
    const close = () => setDrawer(false);
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);

  function closeDrawer() {
    if (!drawer) return;
    setDrawer(false);
    menuButton.current?.focus();
  }

  return <div className={'profile-editor' + (collapsed ? ' rail-closed' : '') + (drawer ? ' drawer-open' : '')}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        if (drawer) closeDrawer();
        else setHelp(false);
      }
    }}>
    <header className="desk-bar">
      <div className="desk-brand">
        <button ref={menuButton} className="drawer-toggle" type="button" aria-label="Toggle navigation"
          aria-controls="profile-nav" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>
          {drawer ? <X size={18}/> : <Menu size={18}/>}
        </button>
        {collapsed && <button type="button" className="rail-expand" aria-label="Expand sidebar"
          onClick={() => setCollapsed(false)}><PanelLeftOpen size={17}/></button>}
        <Brand />
      </div>
      <div className="desk-path">Profile editor <ChevronRight size={13}/><span>{current}</span></div>
      <button className="desk-help-toggle" type="button" aria-expanded={help} onClick={() => {
        closeDrawer();
        setHelp(!help);
        window.scrollTo(0, 0);
      }}><CircleHelp size={15}/>Help</button>
    </header>
    {drawer && <button type="button" className="drawer-shade" tabIndex={-1} aria-label="Close navigation" onClick={closeDrawer}/>}
    <nav id="profile-nav" className="desk-rail" aria-label="Profile navigation">
      <div className="rail-items">
        <a href="/"><Search/>Search</a>
        {creating ? <details open>
          <summary><UserPlus/>Create profile<ChevronDown/></summary>
          <div className="rail-branch">
            {creationMethods.map(({id, label, hint, icon: Icon}) => id !== 'import' && <button key={id} type="button"
              aria-pressed={!review && mode === id} disabled={disabled}
              onClick={() => { closeDrawer(); select(id); }}>
              <Icon/><span>{label}{id === 'ai' && <small>{hint}</small>}</span>
            </button>)}
          </div>
        </details> : <a href="/create"><UserPlus/>Create another profile</a>}
        {creating && <label className="import-file" aria-current={!review && mode === 'import' ? 'page' : undefined}>
          <FileUp/>Import JSON
          <input className="sr-only" type="file" accept=".json,application/json" disabled={disabled}
            onChange={event => {
              const file = event.target.files?.[0];
              if (file) { closeDrawer(); importFile(file); }
              event.target.value = '';
            }} />
        </label>}
      </div>
      <button type="button" className="rail-collapse" aria-label="Collapse sidebar" title="Collapse sidebar"
        onClick={() => setCollapsed(true)}><PanelLeftClose size={16}/></button>
    </nav>
    <main inert={drawer}>
      {help && <section className="desk-help"><button type="button" aria-label="Close help" onClick={() => setHelp(false)}><X size={16}/></button>
        <h2>How profiles work</h2>
        <p>Start with a public portfolio, write the results yourself or import a draft. Review the public details before publishing. Save your private edit link to make changes later. Photos appear in search as soon as you save them.</p>
      </section>}
      {children}
    </main>
  </div>;
}

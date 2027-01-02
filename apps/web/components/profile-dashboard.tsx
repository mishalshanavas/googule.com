'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronsLeft, CircleHelp, FileText, Menu, PanelLeft, Search, Sparkles, X, Plus } from 'lucide-react';
import { Brand } from './brand';
import { creationMethods, type CreationMode } from './creation-methods';
import { sampleName, sampleSearch } from '../../../packages/shared/demo-profiles';

const methods = [
  { ...creationMethods[1], icon: FileText },
  { ...creationMethods[0], icon: Sparkles },
  creationMethods[2],
];

export function CreationOptions({ mode, disabled, select }: {
  mode: CreationMode; disabled: boolean; select: (mode: CreationMode) => void;
}) {
  return <nav className="creation-options" aria-label="Creation method">
    {methods.map(({ id, label, icon: Icon }) => <button type="button" key={id}
      aria-pressed={mode === id} disabled={disabled} onClick={() => select(id)}>
      <Icon size={17}/>{label}
    </button>)}
  </nav>;
}

export function ExampleActions({ photo, useTemplate }: { photo: string; useTemplate: () => void }) {
  return <div className="example-actions">
    <button type="button" onClick={useTemplate} title="Use this template" aria-label="Use this template">
      <img src={photo} alt="" width="24" height="24"/>{sampleName}
    </button>
    <a href={sampleSearch} target="_blank" rel="noopener noreferrer" title="View example" aria-label="View example"><ArrowUpRight size={16}/></a>
  </div>;
}

export function ProfileDashboard({ children, navigation, toolbar, editing, review, published }: {
  children: ReactNode;
  navigation?: ReactNode;
  toolbar: ReactNode;
  editing: boolean;
  review: boolean;
  published: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const help = useRef<HTMLDialogElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const step = published ? 2 : review ? 1 : 0;
  useEffect(() => {
    const wide = matchMedia('(min-width: 900px)');
    const close = () => setDrawer(false);
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, []);
  useEffect(() => {
    if (drawer) sidebar.current?.querySelector('button')?.focus();
  }, [drawer]);
  function closeDrawer() {
    setDrawer(false);
    menu.current?.focus();
  }
  return <div className="profile-editor" data-create={!editing || undefined} data-collapsed={collapsed || undefined} data-drawer={drawer || undefined}
    onKeyDown={event => { if (drawer && event.key === 'Escape') closeDrawer(); }}>
    {navigation && <>
      {drawer && <div className="drawer-shade" onClick={closeDrawer}/>}
      <aside id="desk-nav" aria-label="Editor navigation" ref={sidebar}>
        <div className="desk-brand">
          <Brand/>
          <button type="button" className="sidebar-toggle" aria-controls="desk-nav" aria-expanded="true"
            aria-label="Collapse sidebar" onClick={() => setCollapsed(true)}><ChevronsLeft size={18}/></button>
          <button type="button" className="drawer-toggle" aria-label="Close navigation" onClick={closeDrawer}><X size={19}/></button>
        </div>
        <div className="desk-links" onClick={event => {
          if (drawer && (event.target as HTMLElement).closest('button,a')) setDrawer(false);
        }}>{navigation}</div>
        <div className="desk-tools">
          {editing && <a href="/create"><Plus size={17}/>Create profile</a>}
          <a href="/" target="_blank" rel="noopener noreferrer"><Search size={17}/>Search Googule<ArrowUpRight size={14}/></a>
          <button type="button" onClick={() => help.current?.showModal()}><CircleHelp size={17}/>Help & shortcuts</button>
        </div>
      </aside>
    </>}
    <div className="desk-workspace" inert={drawer}>
      <header className="desk-bar">
        {navigation ? <>
          <button ref={menu} type="button" className="drawer-toggle" aria-label="Open navigation" aria-expanded={drawer}
            aria-controls="desk-nav" onClick={() => setDrawer(true)}><Menu size={19}/></button>
          {collapsed && <button type="button" className="sidebar-toggle" aria-label="Expand sidebar"
            aria-controls="desk-nav" aria-expanded="false" onClick={() => setCollapsed(false)}><PanelLeft size={18}/></button>}
        </> : <Brand/>}
        {toolbar}
        {published && <a href="/create"><Plus size={16}/>Create profile</a>}
      </header>
      <main>
        {!editing && <ol className="sr-only" aria-label="Publishing progress">
          {['Build', 'Review', 'Publish'].map((label, index) =>
            <li key={label} aria-current={index === step ? 'step' : undefined}>{label}</li>)}
        </ol>}
        {children}
      </main>
    </div>
    <dialog className="desk-help" ref={help} aria-labelledby="desk-help-title">
      <button type="button" aria-label="Close help" onClick={() => help.current?.close()}><X size={18}/></button>
      <h2 id="desk-help-title">Editing your profile</h2>
      <p>Enter a name and one search result. Click text or photos to edit them. The sidebar takes you to each section.</p>
      <p>Drag a six-dot handle to reorder items, or focus it and press Alt + ↑ or ↓. Search groups stories and news by category.</p>
      <p>Save a draft in this browser to finish later. Review before publishing and keep your private edit link for future changes.</p>
    </dialog>
  </div>;
}

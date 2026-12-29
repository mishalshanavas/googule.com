import { BlockHandle, reorder } from './block-handle';
import { InlineText } from './inline-text';
import { ArrowUp, ArrowDown, ChevronDown, Globe, Search, ArrowUpRight, X, EyeOff, Eye, RotateCcw } from 'lucide-react';
import { profileQuestions, relatedTerms } from './results';
import { profileAccounts } from './profile-highlights';
import { type Profile, type OptionalSection, resultDestination, MAX_NAME_LENGTH, normalizeName, validSearchPhrase, socialProfile, type Panel } from '../../../packages/shared/profile';

export function MoveButtons<T>({ items, index, label, change }: {
  items: T[]; index: number; label: string; change: (next: T[]) => void;
}) {
  function move(offset: number) {
    const next = [...items];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    change(next);
  }
  if (items.length < 2) return null;
  return <>
    <button type="button" aria-label={'Move ' + label + ' up'} disabled={!index} onClick={() => move(-1)}><ArrowUp size={15}/></button>
    <button type="button" aria-label={'Move ' + label + ' down'} disabled={index === items.length - 1} onClick={() => move(1)}><ArrowDown size={15}/></button>
  </>;
}

// The visible defaults remain automatic until the first change to a list.
export function editableLists(profile: Profile, name: string) {
  const { panel } = profile;
  return {
    questions: panel?.questions?.length ? panel.questions : profileQuestions(panel, profile.results)
      .map(({ question, answer }) => ({ question, answer })),
    relatedSearches: panel?.relatedSearches?.length ? panel.relatedSearches :
      relatedTerms(name, panel).related,
    socialLinks: panel?.socialLinks?.length ? panel.socialLinks :
      [...profileAccounts(profile).values()].map(link => link.replace(/^https:\/\//, '')),
  };
}

type Update = <K extends keyof Panel>(key: K, value: Panel[K]) => void;
type Lists = ReturnType<typeof editableLists>;

function RowTools<T>({ items, group, index, label, change }: {
  items: T[]; group: string; index: number; label: string; change: (next: T[]) => void;
}) {
  return <>
    <BlockHandle group={group} index={index} count={items.length} label={label}
      move={to => change(reorder(items, index, to))}/>
    <button type="button" className="field-action remove-field" aria-label={'Remove ' + label}
      onClick={() => change(items.filter((_, i) => i !== index))}><X size={15}/></button>
  </>;
}

function Visibility({ field, label, panel, update }: {
  field: OptionalSection; label: string; panel?: Panel; update: Update;
}) {
  const hidden = panel?.hiddenSections ?? [];
  const off = hidden.includes(field);
  return <button type="button" className="field-action" title={(off ? 'Show ' : 'Hide ') + label}
    aria-label={(off ? 'Show ' : 'Hide ') + label} onClick={() =>
      update('hiddenSections', off ? hidden.filter(item => item !== field) : [...hidden, field])}>
    {off ? <><Eye size={15}/>Show</> : <EyeOff size={15}/>}
  </button>;
}

export function AboutFields({ panel, website, update, hide }: {
  panel: Panel; website?: URL; update: Update; hide: () => void;
}) {
  const facts = panel.facts ?? [];
  const off = panel.hiddenSections?.includes('website');
  return <section className="knowledge knowledge-search editable-section" id="panel" tabIndex={-1}>
    <div className="knowledge-copy">
      <h2>About<button type="button" className="field-action" title="Hide About" aria-label="Hide About" onClick={hide}><EyeOff size={15}/></button></h2>
      {(website || panel.website !== undefined || off) &&
        <div className="profile-website" data-off={off || undefined}>
          <Globe size={15}/>
          <InlineText id="profile-website" label="Website" placeholder="example.com" limit={180} optional address
            value={panel.website ?? website?.href ?? ''} display={website?.hostname.replace(/^www\./, '')}
            change={value => update('website', value)}/>
          <Visibility field="website" label="website" panel={panel} update={update}/>
        </div>}
      <p><InlineText id="about-description" label="Description" placeholder="Write a short introduction…" multiline
        value={panel.description} limit={600} change={value => update('description', value)}/></p>
      {panel.source !== undefined && <p className="knowledge-source">
        <InlineText id="panel-source" label="Source" optional limit={180} value={panel.source} change={value => update('source', value)}/>
      </p>}
      {!!facts.length && <dl className="knowledge-facts">
        {facts.map((fact, i) => <div key={i} data-group="facts" data-position={i}>
          <dt><InlineText label={'Fact ' + (i + 1) + ' label'} placeholder="Fact name" limit={60} value={fact.label}
            change={label => update('facts', facts.map((row, n) => n === i ? { ...row, label } : row))}/></dt>
          <dd><InlineText label={'Fact ' + (i + 1) + ' value'} placeholder="Details" limit={180} value={fact.value}
            change={value => update('facts', facts.map((row, n) => n === i ? { ...row, value } : row))}/>
            <RowTools group="facts" label={'fact ' + (i + 1)} items={facts} index={i} change={next => update('facts', next)}/>
          </dd>
        </div>)}
      </dl>}
    </div>
  </section>;
}

export function PanelFields({ field, panel, update, defaults }: {
  field: keyof Lists; panel?: Panel; defaults: Lists; update: Update;
}) {
  const { questions, relatedSearches, socialLinks } = defaults;
  const off = panel?.hiddenSections?.includes(field);
  const custom = !!panel?.[field]?.length;
  const rows = defaults[field];
  if (!rows.length && !off) return null;
  const label = field === 'questions' ? 'questions' : field === 'socialLinks' ? 'social profiles' : 'related searches';
  const tools = <>
    {custom && <button type="button" className="field-action" title="Use automatic" aria-label={'Use automatic ' + label}
      onClick={() => update(field, undefined)}><RotateCcw size={14}/></button>}
    <Visibility field={field} label={label} panel={panel} update={update}/>
  </>;
  const props = { 'data-off': off || undefined, 'data-automatic': !custom || undefined, tabIndex: -1 };
  if (field === 'questions') return <section {...props} id="questions" className="paa editable-section">
    <h2>People also ask{tools}</h2>
    {questions.map((item, i) => <details key={i} data-group="questions" data-position={i}>
      <summary>
        <InlineText label={'Question ' + (i + 1)} placeholder="Question" limit={140} value={item.question}
          change={question => update(field, questions.map((row, n) => n === i ? { ...row, question } : row))}/>
        <ChevronDown size={18} aria-hidden="true"/>
      </summary>
      <div className="paa-answer">
        <InlineText label={'Answer ' + (i + 1)} placeholder="Answer" limit={400} multiline value={item.answer}
          change={answer => update(field, questions.map((row, n) => n === i ? { ...row, answer } : row))}/>
        <RowTools group={field} label={'question ' + (i + 1)} items={questions} index={i} change={next => update(field, next)}/>
      </div>
    </details>)}
  </section>;
  if (field === 'socialLinks') return <section {...props} id="links" className="profile-links editable-section">
    <h2>Profiles{tools}</h2>
    <div>{socialLinks.map((url, i) => <span key={i} data-group={field} data-position={i}>
      <InlineText label={'Social profile ' + (i + 1)} placeholder="github.com/account" limit={180} value={url}
        address social display={socialProfile(url)?.network}
        change={value => update(field, socialLinks.map((row, n) => n === i ? value : row))}/>
      <ArrowUpRight size={15}/>
      <RowTools group={field} label={'social profile ' + (i + 1)} items={socialLinks} index={i} change={next => update(field, next)}/>
    </span>)}</div>
  </section>;
  return <section {...props} id="related" className="related editable-section">
    <h2>People also search for{tools}</h2>
    <div className="related-list">{relatedSearches.map((term, i) => <div key={i} data-group={field} data-position={i}>
      <InlineText label={'Related search ' + (i + 1)} placeholder="Related search" limit={MAX_NAME_LENGTH} value={term} related
        change={value => update(field, relatedSearches.map((row, n) => n === i ? value : row))}/>
      <Search size={16}/>
      <RowTools group={field} label={'related search ' + (i + 1)} items={relatedSearches} index={i} change={next => update(field, next)}/>
    </div>)}</div>
  </section>;
}

export function validatePanelFields(form: HTMLFormElement) {
  for (const input of form.querySelectorAll<HTMLInputElement>('[data-related-search]')) {
    if (!input.closest('[data-automatic]') && !validSearchPhrase(normalizeName(input.value))) {
      input.setCustomValidity('Enter a search phrase up to 80 characters with letters or numbers and no leading #.');
    }
  }
  const website = form.querySelector<HTMLInputElement>('#profile-website');
  if (website?.value && !resultDestination(website.value)) website.setCustomValidity('Enter a public website address.');
  const networks = new Set<string>();
  for (const input of form.querySelectorAll<HTMLInputElement>('[data-social-link]')) {
    if (input.closest('[data-automatic]')) continue;
    const link = socialProfile(input.value);
    if (!link) input.setCustomValidity('Enter a profile URL from Instagram, LinkedIn, GitHub, Facebook, X, YouTube, TikTok, Threads or Bluesky.');
    else if (networks.has(link.network)) input.setCustomValidity('Add only one profile per network.');
    else {
      input.setCustomValidity('');
      networks.add(link.network);
    }
  }
}

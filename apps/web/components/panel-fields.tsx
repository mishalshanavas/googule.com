import { Plus, Trash2 } from 'lucide-react';
import { MAX_NAME_LENGTH, normalizeName, validSearchPhrase, socialProfile, type Panel } from '../../../packages/shared/profile';

export function PanelFields({ section, panel, update }: {
  section: 'links' | 'questions';
  panel: Panel;
  update: <K extends keyof Panel>(key: K, value: Panel[K]) => void;
}) {
  const { questions = [], relatedSearches = [], socialLinks = [] } = panel;
  if (section === 'questions') return <fieldset className="panel-fields">
    <legend>People also ask</legend>
    {questions.map(({ question, answer }, index) => <div key={index}>
      <div className="editor-row">
        <input required maxLength={140} placeholder="Question" aria-label={'Question ' + (index + 1)} value={question}
          onChange={event => update('questions', questions.map((item, i) =>
            index === i ? { ...item, question: event.target.value } : item))} />
        <button type="button" aria-label={'Remove question ' + (index + 1)}
          onClick={() => update('questions', questions.filter((_, i) => i !== index))}><Trash2 size={16}/></button>
      </div>
      <textarea required maxLength={400} rows={2} placeholder="Answer" aria-label={'Answer ' + (index + 1)} value={answer}
        onChange={event => update('questions', questions.map((item, i) =>
          index === i ? { ...item, answer: event.target.value } : item))} />
    </div>)}
    {questions.length < 6 && <button type="button" onClick={() => update('questions', [...questions, { question: '', answer: '' }])}>
      <Plus size={16}/>Add question</button>}
  </fieldset>;
  return <>
    <fieldset className="panel-fields">
      <legend>Social profiles</legend>
      <p>Enter one account URL per network, or leave empty to use links from results.</p>
      {socialLinks.map((address, index) => <div className="editor-row" key={index}>
        <input required maxLength={180} autoCapitalize="none" spellCheck={false} data-social-link
          placeholder="instagram.com/account" aria-label={'Social profile ' + (index + 1)}
          value={address} onChange={event => update('socialLinks', socialLinks.map((item, i) =>
            index === i ? event.target.value : item))} />
        <button type="button" aria-label={'Remove social profile ' + (index + 1)}
          onClick={() => update('socialLinks', socialLinks.filter((_, i) => i !== index))}><Trash2 size={16}/></button>
      </div>)}
      {socialLinks.length < 10 && <button type="button" onClick={() => update('socialLinks', [...socialLinks, ''])}>
        <Plus size={16}/>Add social profile</button>}
    </fieldset>
    <fieldset className="panel-fields">
      <legend>People also search for</legend>
      {relatedSearches.map((query, index) => <div className="editor-row" key={index}>
        <input required maxLength={MAX_NAME_LENGTH} data-related-search aria-label={'Related search ' + (index + 1)} placeholder="Search phrase"
          value={query} onChange={event => update('relatedSearches', relatedSearches.map((item, i) =>
            index === i ? event.target.value : item))} />
        <button type="button" aria-label={'Remove related search ' + (index + 1)}
          onClick={() => update('relatedSearches', relatedSearches.filter((_, i) => i !== index))}><Trash2 size={16}/></button>
      </div>)}
      {relatedSearches.length < 6 && <button type="button" onClick={() => update('relatedSearches', [...relatedSearches, ''])}>
        <Plus size={16}/>Add related search</button>}
    </fieldset>
  </>;
}

export function validateSocialLinks(form: HTMLFormElement) {
  for (const input of form.querySelectorAll<HTMLInputElement>('[data-related-search]')) {
    input.setCustomValidity(validSearchPhrase(normalizeName(input.value)) ? '' : 'Enter a search phrase with letters or numbers and no leading #.');
  }
  const networks = new Set<string>();
  for (const input of form.querySelectorAll<HTMLInputElement>('[data-social-link]')) {
    const link = socialProfile(input.value);
    if (!link) input.setCustomValidity('Enter a profile URL from Instagram, LinkedIn, GitHub, Facebook, X, YouTube, TikTok, Threads or Bluesky.');
    else if (networks.has(link.network)) input.setCustomValidity('Add only one profile per network.');
    else {
      input.setCustomValidity('');
      networks.add(link.network);
    }
  }
}

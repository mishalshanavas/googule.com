import { AlignLeft, BookOpen, ExternalLink, Globe, Heading, Image, Link2, ListPlus, MessageCircleQuestion,
  Newspaper, NotebookText, Plus, Search, Star, Tags, TextQuote, Type } from 'lucide-react';
import { MAX_PHOTOS, MAX_RESULTS, type Panel } from '../../../packages/shared/profile';

const groups = [
  ['Profile', [
    ['description', 'About', NotebookText], ['subtitle', 'Subtitle', Heading], ['facts', 'Custom fact', ListPlus],
    ['website', 'Website', Globe], ['source', 'Source', TextQuote], ['socialLinks', 'Social profile', Link2],
    ['photo', 'Photo', Image], ['photoCredit', 'Photo credit', Type], ['keywords', 'Keyword', Tags],
  ]],
  ['Search results', [
    ['result', 'Search result', ExternalLink], ['featured', 'Featured result', Star], ['stories', 'Profile story', BookOpen],
    ['news', 'News article', Newspaper], ['questions', 'Question and answer', MessageCircleQuestion],
    ['relatedSearches', 'Related search', Search], ['playful', 'Playful result', AlignLeft],
  ]],
] as const;

export type Addition = typeof groups[number][1][number][0];

export function AddFields({ add, counts, panel, disabled }: {
  add: (field: Addition) => void; counts: Record<'photo' | 'result' | 'featured' | 'facts' | 'socialLinks' | 'relatedSearches' | 'questions', number>;
  panel?: Panel; disabled: boolean;
}) {
  function full(field: Addition) {
    switch (field) {
      case 'photo': return counts.photo >= MAX_PHOTOS;
      case 'facts': case 'socialLinks': return counts[field] >= 10;
      case 'questions': case 'relatedSearches': return counts[field] >= 6;
      case 'featured': return counts.featured >= 2 || counts.result >= MAX_RESULTS;
      case 'result': case 'stories': case 'news': return counts.result >= MAX_RESULTS;
      default: return false;
    }
  }
  return <>
    <button type="button" className="add-fields" aria-label="Add fields" popoverTarget="field-picker" disabled={disabled}>
      <Plus size={17}/><span>Add fields</span>
    </button>
    <div id="field-picker" popover="auto" aria-label="Add fields">
      {groups.map(([heading, fields]) => <section key={heading}>
        <h2>{heading}</h2>
        {fields.map(([id, label, Icon]) => {
          const exists = id === 'keywords' || id === 'playful' ? false :
            id === 'description' ? !!panel : (id === 'subtitle' || id === 'source' || id === 'website' || id === 'photoCredit') && !!panel?.[id];
          return <button type="button" key={id} disabled={full(id)} onClick={event => {
            event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
            add(id);
          }}><Icon size={16}/>{label}{(exists || full(id)) && <small>{full(id) ? 'Full' : 'Edit'}</small>}</button>;
        })}
      </section>)}
    </div>
  </>;
}

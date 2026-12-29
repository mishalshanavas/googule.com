import { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { playfulResults } from '../../../packages/shared/profile-draft';

type Choice = ReturnType<typeof playfulResults>[number];

export function PlayfulPicker({ name, selected, toggle, disabled, full }: {
  name: string; selected: (choice: Choice) => boolean; toggle: (choice: Choice) => void;
  disabled: boolean; full?: boolean;
}) {
  const choices = playfulResults(name);
  const [index, setIndex] = useState(0);
  const choice = choices[index];
  const count = choices.filter(selected).length;
  const added = selected(choice);
  return <details id="playful" className="playful-results">
    <summary>Playful results {count > 0 && <span>({count} added)</span>} <ChevronDown size={15}/></summary>
    <div className="joke-browser">
      <div className="editor-row">
        <select aria-label="Choose a joke" value={index} onChange={event => setIndex(Number(event.target.value))}>
          {choices.map((item, i) => <option key={item.id} value={i}>{item.label}{selected(item) ? ' ✓' : ''}</option>)}
        </select>
        <button type="button" aria-label="Previous joke" onClick={() => setIndex((index + choices.length - 1) % choices.length)}><ChevronLeft size={16}/></button>
        <span>{index + 1} / {choices.length}</span>
        <button type="button" aria-label="Next joke" onClick={() => setIndex((index + 1) % choices.length)}><ChevronRight size={16}/></button>
      </div>
      <div aria-live="polite">
        <strong>{choice.result.title}</strong>
        <p>{choice.result.snippet}</p>
      </div>
      <button type="button" className="outline-action" disabled={disabled || (full && !added)} onClick={() => toggle(choice)}>
        {added ? 'Remove from results' : full ? 'Result limit reached' : 'Add to results'}
      </button>
    </div>
  </details>;
}

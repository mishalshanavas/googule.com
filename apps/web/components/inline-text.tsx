import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';

// Typing should update just this field. Refresh the rest of the preview on pause
// and flush on blur, before a click can save, reorder or switch sections.
function useTyping(value: string, change: (text: string) => void) {
  const [draft, setDraft] = useState<string>();
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function flush(text: string) {
    window.clearTimeout(timer.current);
    setDraft(undefined);
    if (text !== value) change(text);
  }
  function type(text: string) {
    window.clearTimeout(timer.current);
    setDraft(text);
    timer.current = window.setTimeout(() => flush(text), 350);
  }
  return {
    text: draft ?? value, type, flush,
    onBlur: () => { if (draft !== undefined) flush(draft); },
  };
}

export function TextInput({ value, change, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur'> & {
  value: string; change: (value: string) => void;
}) {
  const { text, type, onBlur } = useTyping(value, change);
  return <input {...props} value={text} onChange={event => type(event.target.value)} onBlur={onBlur}/>;
}

// Keep the browser's native selection, undo and IME handling at the point of editing.
export function InlineText({ label, value, change, limit, placeholder, id, multiline, optional, address, display, related, social }: {
  label: string; value: string; change: (text: string) => void; limit: number;
  id?: string; placeholder?: string; multiline?: boolean; optional?: boolean;
  address?: boolean; display?: string; related?: boolean; social?: boolean;
}) {
  const { text, type, onBlur, flush } = useTyping(value, change);
  const before = useRef(value);
  const cancel = useRef(false);
  const props = {
    id, 'aria-label': label, value: text, maxLength: limit, placeholder: placeholder ?? label, required: !optional,
    onFocus: () => { before.current = value; },
    onBlur: () => {
      if (cancel.current) {
        cancel.current = false;
        flush(before.current);
      } else onBlur();
    },
    onKeyDown(event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        cancel.current = true;
        event.currentTarget.blur();
      } else if (event.key === 'Enter' && (!multiline || event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        event.currentTarget.blur();
      }
    },
  };
  if (address) return <span className="inline-address">
    <span aria-hidden="true">{display || value || props.placeholder}</span>
    <input {...props} className="preview-text" autoComplete="off" autoCapitalize="none" spellCheck={false}
      data-social-link={social || undefined} onChange={event => type(event.target.value)} />
  </span>;
  return <textarea {...props} className="preview-text" rows={1} data-related-search={related || undefined}
    onChange={event => type(multiline ? event.target.value : event.target.value.replace(/[\r\n]+/g, ' '))}/>;
}

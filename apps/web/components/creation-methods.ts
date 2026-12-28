import { FileUp, MessageSquareText, PenLine } from 'lucide-react';

export const creationMethods = [
  { id: 'ai', label: 'Googule AI', hint: 'Start with a portfolio link or bio', icon: MessageSquareText },
  { id: 'manual', label: 'Write manually', hint: 'Build your results from scratch', icon: PenLine },
  { id: 'import', label: 'Import JSON', hint: 'Open a saved profile draft', icon: FileUp },
] as const;

export type CreationMode = typeof creationMethods[number]['id'];

export function creationMode(value: string | null): CreationMode {
  return creationMethods.find(method => method.id === value)?.id ?? 'ai';
}

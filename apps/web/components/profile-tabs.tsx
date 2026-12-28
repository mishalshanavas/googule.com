import { Image, Link2, List, MessageCircleQuestion, NotebookText, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';

export const profileTabs = [
  { id: 'identity', label: 'Profile', icon: UserRound },
  { id: 'results', label: 'Results', icon: List },
  { id: 'photo', label: 'Photos', icon: Image },
  { id: 'panel', label: 'About', icon: NotebookText },
  { id: 'links', label: 'Links', icon: Link2 },
  { id: 'questions', label: 'Q&A', icon: MessageCircleQuestion },
] as const;

export type ProfileSection = typeof profileTabs[number]['id'];

export function ProfileTabs({ active, select }: {
  active: ProfileSection; select: (section: ProfileSection) => void;
}) {
  return <div className="profile-tabs" role="tablist" aria-label="Profile sections">
    {profileTabs.map(({ id, label, icon: Icon }, index) => <button key={id} id={'tab-' + id}
      type="button" role="tab" aria-selected={id === active} aria-controls={id} tabIndex={id === active ? 0 : -1}
      onClick={() => select(id)} onKeyDown={event => {
        const count = profileTabs.length;
        let target: number;
        switch (event.key) {
          case 'ArrowLeft': target = (index + count - 1) % count; break;
          case 'ArrowRight': target = (index + 1) % count; break;
          case 'Home': target = 0; break;
          case 'End': target = count - 1; break;
          default: return;
        }
        event.preventDefault();
        const next = profileTabs[target].id;
        select(next);
        document.getElementById('tab-' + next)?.focus();
      }}>
      <Icon size={16} aria-hidden="true"/>{label}
    </button>)}
  </div>;
}

export function TabPanel({ id, active, children }: {
  id: ProfileSection; active: ProfileSection; children: ReactNode;
}) {
  return <section id={id} role="tabpanel" aria-labelledby={'tab-' + id} hidden={id !== active}>
    {children}
  </section>;
}

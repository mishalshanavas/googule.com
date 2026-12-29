import { Image, Link2, List, MessageCircleQuestion, NotebookText, UserRound } from 'lucide-react';

export const profileTabs = [
  { id: 'identity', label: 'Profile', icon: UserRound },
  { id: 'results', label: 'Search results', icon: List },
  { id: 'photo', label: 'Photos', icon: Image },
  { id: 'panel', label: 'About', icon: NotebookText },
  { id: 'links', label: 'Links', icon: Link2 },
  { id: 'questions', label: 'Q&A', icon: MessageCircleQuestion },
] as const;

export type ProfileSection = typeof profileTabs[number]['id'];

export function ProfileTabs({ active, select, counts }: {
  counts: Partial<Record<ProfileSection, number>>; active: ProfileSection; select: (section: ProfileSection) => void;
}) {
  return <nav className="profile-tabs" aria-label="On this page">
    {profileTabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-label={label}
      aria-controls={id} aria-current={id === active ? 'location' : undefined} onClick={() => select(id)}>
      <Icon size={17} aria-hidden="true"/>{label}
      {!!counts[id] && <small>{counts[id]}</small>}
    </button>)}
  </nav>;
}

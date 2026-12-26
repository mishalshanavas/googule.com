import type { Metadata } from 'next';
import { Editor } from '../../components/editor';

export const metadata: Metadata = { title: 'Edit your profile', robots: { index: false, follow: false } };

export default function EditPage() {
  return <Editor editing />;
}

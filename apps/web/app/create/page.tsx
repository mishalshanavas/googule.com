import type { Metadata } from 'next';
import { Editor } from '../../components/editor';

export const metadata: Metadata = { title: 'Create a profile', robots: { index: false, follow: false } };

export default function CreatePage() {
  return <Editor />;
}

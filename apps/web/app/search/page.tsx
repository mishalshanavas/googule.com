import type { Metadata } from 'next';
import { Search } from '../../components/search';

export const metadata: Metadata = { title: 'Search', robots: { index: false, follow: false } };

export default async function SearchPage() {
  if (process.env.NODE_ENV === 'development') {
    const { default: portrait } = await import('../../assets/maple-quill.webp');
    return <Search demoPhoto={{ name: 'maple quill', src: portrait.src, alt: 'Illustrative portrait of Maple Quill at a bookbinding bench' }} />;
  }
  return <Search />;
}

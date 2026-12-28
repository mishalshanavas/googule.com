import './profile.css';
import type { Metadata } from 'next';
import { examplePhotos } from '../../assets/maple';
import { Search } from '../../components/search';

export const metadata: Metadata = { title: 'Search', robots: { index: false, follow: false } };

export default function SearchPage() {
  return <Search examplePhotos={examplePhotos} />;
}

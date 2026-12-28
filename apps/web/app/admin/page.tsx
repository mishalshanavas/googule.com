import type { Metadata } from 'next';
import { Admin } from '../../components/admin';
import './admin.css';

export const metadata: Metadata = { title: 'Administration', robots: { index: false, follow: false } };

export default function AdminPage() {
  return <Admin />;
}

import type { ReactNode } from 'react';
import { Geist } from 'next/font/google';
import '../editor.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' });

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <div className={geist.variable}>{children}</div>;
}

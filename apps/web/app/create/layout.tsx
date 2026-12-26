import type { ReactNode } from 'react';
import { Geist } from 'next/font/google';
import '../dashboard.built.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' });

export default function CreateLayout({ children }: { children: ReactNode }) {
  return <div className={geist.variable}>{children}</div>;
}

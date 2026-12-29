export const ADMIN_HEADER = 'x-googule-admin-key';

export interface AdminProfile {
  id: string;
  name: string;
  aliases: string[];
  revision: number;
  reports: number;
  epoch: number;
  hidden: boolean;
  blocked: boolean;
  sharedUntil?: number;
}

export interface AdminPage {
  profiles: AdminProfile[];
  cursor?: string;
}

export interface AdminDebate {
  id: string;
  topic: string;
  expiresAt: number;
}

export type ReviewAction = 'hide' | 'restore' | 'clear';

// Role levels and which modules each level sees in the app navigation.
// This only shapes the menu. Real access control lives in Supabase RLS.

import type { IconName } from './icons';

export const ROLES = ['owner', 'dm', 'gm', 'shift_lead', 'team_member'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  dm: 'District Manager',
  gm: 'General Manager',
  shift_lead: 'Shift Lead',
  team_member: 'Team Member',
};

/** Higher number = more access. */
export const ROLE_RANK: Record<Role, number> = {
  team_member: 1,
  shift_lead: 2,
  gm: 3,
  dm: 4,
  owner: 5,
};

export function atLeast(role: Role, min: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[min];
}

export type NavGroup = 'store' | 'manage' | 'admin';

export interface NavItem {
  key: string;
  label: string;
  /** Short label for the phone tab bar. */
  short?: string;
  path: string;
  icon: IconName;
  group: NavGroup;
  /** Lowest role that sees this item. */
  minRole: Role;
  /** Also shown to people flagged as repair techs (e.g. Mark), whatever their role. */
  tech?: boolean;
  /** Pin to the phone tab bar (max 4; the rest go under More). */
  tab?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'home', label: 'Home', path: '/', icon: 'home', group: 'store', minRole: 'team_member', tab: true },
  { key: 'repairs', label: 'Repairs', path: '/repairs', icon: 'wrench', group: 'store', minRole: 'team_member', tab: true, tech: true },
  { key: 'checklists', label: 'Checklists', path: '/checklists', icon: 'check', group: 'store', minRole: 'team_member', tab: true },
  { key: 'schedule', label: 'Schedule & labor', short: 'Schedule', path: '/schedule', icon: 'calendar', group: 'store', minRole: 'team_member' },
  { key: 'training', label: 'Training', path: '/training', icon: 'book', group: 'store', minRole: 'team_member' },
  { key: 'announcements', label: 'Announcements', short: 'News', path: '/announcements', icon: 'megaphone', group: 'store', minRole: 'team_member' },
  { key: 'inventory', label: 'Inventory', path: '/inventory', icon: 'box', group: 'manage', minRole: 'shift_lead' },
  { key: 'numbers', label: 'Store numbers', short: 'Numbers', path: '/numbers', icon: 'chart', group: 'manage', minRole: 'gm' },
  { key: 'tech-pay', label: 'Tech hours & receipts', short: 'Pay', path: '/tech-pay', icon: 'receipt', group: 'manage', minRole: 'owner', tech: true },
  { key: 'team', label: 'Team & stores', short: 'Team', path: '/team', icon: 'users', group: 'admin', minRole: 'gm' },
  { key: 'settings', label: 'Settings', path: '/settings', icon: 'gear', group: 'admin', minRole: 'owner' },
];

export const NAV_GROUP_LABELS: Record<NavGroup, string> = {
  store: 'Store',
  manage: 'Manage',
  admin: 'Admin',
};

export function navFor(role: Role, opts: { isTech?: boolean } = {}): NavItem[] {
  return NAV_ITEMS.filter((i) => atLeast(role, i.minRole) || (opts.isTech && i.tech));
}

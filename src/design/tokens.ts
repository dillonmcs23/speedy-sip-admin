// Speedy Sip design tokens for use in TypeScript (charts, canvas, inline styles).
// Keep in sync with tokens.css. Speedy Sip, LLC proprietary.

export const brand = {
  swigRed: '#cc1a33', // Pantone 1797 C
  swigRedHover: '#b3162d',
  swigBurgundy: '#7a232e', // Pantone 188 C, "drop shadow"
  swigRed50: '#fdf1f2',
  black: '#111111',
  white: '#ffffff',
} as const;

export const gray = {
  25: '#fafafa',
  50: '#f5f5f6',
  100: '#ececee',
  200: '#dcdce0',
  400: '#9a9aa2',
  600: '#5d5d66',
  800: '#2b2b31',
  900: '#1b1b1f',
} as const;

export const BRAND_ASSETS = {
  badge: '/brand/swig-badge-512.png',
  badgeSmall: '/brand/swig-badge-96.png',
  badgeLarge: '/brand/swig-badge-1024.png',
  appleTouchIcon: '/brand/apple-touch-icon.png',
  favicon: '/brand/favicon-32.png',
} as const;

export const COMPANY = {
  legalName: 'Speedy Sip, LLC',
  appName: 'Speedy Sip',
  region: 'Swig Idaho',
  proprietaryNotice: 'Speedy Sip, LLC proprietary information. For internal use only.',
} as const;

/** Repair ticket workflow: Reported > Acknowledged > Solution planned > Fixed. */
export const REPAIR_STATUSES = [
  { key: 'reported', label: 'Reported', pill: 'ss-pill-reported' },
  { key: 'acknowledged', label: 'Acknowledged', pill: 'ss-pill-acknowledged' },
  { key: 'planned', label: 'Solution planned', pill: 'ss-pill-planned' },
  { key: 'fixed', label: 'Fixed', pill: 'ss-pill-fixed' },
] as const;

export type RepairStatus = (typeof REPAIR_STATUSES)[number]['key'];

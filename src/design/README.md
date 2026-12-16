# Speedy Sip design system

Everything that makes the app look like Swig. Speedy Sip, LLC proprietary.

## Brand
- Swig Red, Pantone 1797 C, `#CC1A33` (from the vector art in the Swig Sign Family 2025 catalogue)
- Burgundy / drop shadow, Pantone 188 C, `#7A232E`
- Black and white. No other brand colors; grays are neutral UI only.
- Logo: `public/brand/swig-badge-*.png` (transparent), icons `public/brand/icon-*.png`, `apple-touch-icon.png`, `favicon-32.png`.
- Headings: Montserrat 800/900 (bundled, OFL). Body: system font.

## Use
```tsx
// main.tsx
import './design/tokens.css';

// App.tsx
import { AppShell } from './design';
<AppShell role={profile.role} isTech={profile.is_tech} context="Swig Nampa">
  <Outlet />
</AppShell>
```
`AppShell` uses `NavLink` from `react-router` (v7). `navFor(role)` in `nav.ts` decides which modules a role sees.
That only shapes the menu; real permissions are Supabase RLS.

Mount `<StyleGuide />` at `/design` to preview everything.

## Roles
Owner > District Manager > General Manager > Shift Lead > Team Member, plus an `isTech` flag for repair techs (Mark).

## index.html
```html
<link rel="icon" type="image/png" href="/brand/favicon-32.png" />
<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" />
<meta name="theme-color" content="#CC1A33" />
```

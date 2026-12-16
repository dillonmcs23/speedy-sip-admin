# Speedy Sip design system

Everything that makes the app look like Swig. Speedy Sip, LLC proprietary.

## Brand
- Swig Red, Pantone 1797 C, `#CC1A33` (from the vector art in the Swig Sign Family 2025 catalogue)
- Burgundy / drop shadow, Pantone 188 C, `#7A232E`
- Black and white. No other brand colors; grays are neutral UI only.
- Logo: `public/brand/swig-badge-*.png` (transparent), icons `public/brand/icon-*.png`, `apple-touch-icon.png`, `favicon-32.png`.
- Headings: Montserrat 800/900 (bundled, OFL). Body: system font.

## Use
- `src/main.tsx` imports `design/tokens.css` before `index.css`. `index.css` maps its short names (`--red`, `--line`, `--ink`...) onto these tokens, so existing pages follow the design.
- `src/pages/Layout.tsx` renders `<AppShell items=... />`. Items come from `areasFor(profile)` plus `labelFor/pathFor/iconFor`, so a new module shows up in the menu by itself. Phones get the first three as tabs plus a More sheet; computers get a sidebar.
- Components (`Button`, `Card`, `RepairStatusPill`, `TextField`, `SelectField`, `TextAreaField`, `PageHeader`, `StatCard`, `EmptyState`, `SwigLogo`, `ProprietaryFooter`) use `ss-*` classes. New module pages should prefer them.
- `<StyleGuide />` (src/design/StyleGuide.tsx) shows everything on one page.
- Logo: `public/brand/swig-badge-{96,192,512,1024}.png`, transparent, cut from the catalogue at 600 dpi.

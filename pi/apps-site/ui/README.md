# Apps site (ui)

The apps download page: Vite, React, TypeScript, Tailwind v4. Dark only, hash routes (`#/app/<slug>`), no server code.
The hero is `src/components/ui/halo-ring-hero.tsx` (three.js, loaded on its own after the page).

- `npm run dev` / `npm run build` / `npm run preview` (the preview sends the same content policy nginx will).
- The app list is `public/data.json`, written by `py ../build.py --data public` from `../apps.json` plus the GitHub release cache
  (`../sync.py`). Stop the dev server before rewriting it on Windows.
- Pictures: put raw screenshots in `shots-src/<slug>/` (not committed) and run `py scripts/make_cards.py`; it writes
  `public/shots`, `public/cards` and the `screens`, `cards` and `cover` fields in `../apps.json`. PocketDesk also gets two
  drawn cards (icon and Cat Hop cat). `py scripts/make_sky.py` redraws the sky.

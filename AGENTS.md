# homelab dashboard

Read `PRODUCT.md`, `DESIGN.md`, `docs/spec.md` first.

## Layout
- `web/` Next.js (App Router, TypeScript, Tailwind v4, lucide-react)
- `mobile/` Flutter, Android
- `pi/` helper (root, fixed actions), userd (terminal and files, runs as the login user), installer, bundle script, CasaOS migration
- `design/` approved mockups; `docs/spec.md` scope and backend decision

## Commands
- Web: `cd web && npm install && npm run dev` / `npm test` / `npm run build`
- Phone: `cd mobile && flutter run` / `flutter analyze` / `flutter test` / `flutter build apk --release`
- Helper tests (on Linux): `cd pi && python3 -m unittest test_helper`
- Local web without the Pi: `node web/dev/fake-helper.mjs`, then run with `HELPER_SOCKET=8799` and `AUTH_FILE=<test file>`
- Deploy: see docs/spec.md

## Rules
- The helper is the only root part: add actions to its fixed list with tests, never pass input to a shell.
- `pi/userd.py` gives a real shell and file access, so it must never run as root, must check the password itself before anything but `/unlock`, and must keep every file path inside its named folders. Change it only with tests (`python3 -m unittest test_userd`, Linux).
- `web/lib/homelab.ts` and `mobile/lib/homelab.dart` mirror each other; change both, with tests.
- Never install or build on the Pi.
- No secrets, passwords or the Pi's addresses in the repo.
- npm only; `pnpm-lock.yaml` stays untracked. Small, descriptive commits.

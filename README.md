# BudgIT

A personal budget forecaster. It answers two questions: how much is safe to
put on the SoFi card today, and when the card reaches $0.

Built with Next.js, React and TypeScript. One codebase serves phone and
desktop.

## Run it on your PC (Windows)

1. Install Node.js 22 LTS from https://nodejs.org (the "LTS" button) and
   Git from https://git-scm.com/download/win if you do not have it.
2. Clone into your working folder (it must be empty) and install:

   ```powershell
   cd C:\dev\BudgIT
   git clone https://github.com/HeavyGains/budgit.git .
   npm install
   ```

3. Start the one dev server:

   ```powershell
   npm run dev
   ```

4. Open http://localhost:3000.

### Open it on your phone (same Wi-Fi)

`npm run dev` prints a **Network** address such as `http://192.168.1.20:3000`.
Open that on your phone. If Windows asks whether to allow Node.js on private
networks, choose **Allow**. Access from outside your home comes later
(PR 15).

## Scripts

| Command             | What it does                      |
| ------------------- | --------------------------------- |
| `npm run dev`       | Dev server with live reload       |
| `npm run build`     | Production build                  |
| `npm start`         | Serve the production build        |
| `npm run lint`      | ESLint                            |
| `npm run typecheck` | TypeScript check                  |
| `npm test`          | Unit tests (Vitest)               |
| `npm run db:generate` | New migration after a schema change |

## Your data

Everything is stored in one file, `budgit.db`, next to `package.json`. It is
created on first use and never committed to Git. To start over, stop the dev
server and delete that file. Schema changes ship as migrations in `drizzle/`
and are applied automatically when the app starts.

## Layout

- `src/app/` screens: Home, Activity, Bills, Ask, Plan, Budget, Settings, More
- `src/components/AppShell.tsx` phone tab bar and plus button, desktop sidebar (900px and wider)
- `src/app/globals.css` the Money theme tokens (light and dark) and layout
- `src/lib/prefs.ts` theme and privacy blur, saved per device
- `src/db/` database connection and tables (SQLite through libSQL and Drizzle)
- `src/app/accounts/` Accounts screen and the actions that save to the database

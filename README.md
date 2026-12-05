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

4. Open http://localhost:3001.

### Open it on your phone (same Wi-Fi)

On your phone, open `http://<your PC IP>:3001`, for example
`http://192.168.1.20:3001`. If Windows asks whether to allow Node.js on private
networks, choose **Allow**. Access from outside your home comes later
(PR 15).

## Keep it running (always on)

BudgIT can run in the background as a production build, start when you sign
in to Windows, and restart itself if it crashes.

```powershell
npm run live:install   # once: start BudgIT at every sign-in, and start it now
npm run live:status    # is it running? shows the last log lines
npm run live:update    # after pulling new code: rebuild and restart
```

To try a branch with live reload, free the port first:

```powershell
npm run live:stop
npm run dev
```

When you are done, press Ctrl+C and run `npm run live:update` (or
`npm run live:start` if the code did not change). Only one server can use
port 3001 at a time. The log is `logs/live.log`. `npm run live:uninstall`
removes the auto-start.

The PC has to stay awake for your phone to reach it: in Settings, System,
Power, set "Make my device sleep after" to Never when plugged in.

## Scripts

| Command             | What it does                      |
| ------------------- | --------------------------------- |
| `npm run dev`       | Dev server with live reload on port 3001 |
| `npm run build`     | Production build                  |
| `npm start`         | Serve the production build on port 3001 |
| `npm run live:*`    | Always-on server: install, uninstall, start, stop, update, status |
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

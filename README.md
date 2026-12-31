# resolution-bingo

New Year's resolution bingo for family and friends. Plan and decisions: [docs/PLAN.md](docs/PLAN.md).

## Run locally

You need Node 22+ and a Postgres database.

```bash
npm install
cp .env.example .env.local   # then fill in DATABASE_URL and SITE_ADMIN_EMAILS
npm run db:migrate
npm run dev                  # http://localhost:3000
```

Without `SENDER_EMAIL` / `SENDER_PASSWORD`, emails are not sent in development:
the sign-in link is printed in the terminal running `npm run dev`. Without
`ANTHROPIC_API_KEY`, square labels and icons use a built-in keyword match.

First run: open the site, enter the email you put in `SITE_ADMIN_EMAILS`, open
the printed link, then go to **Admin** and make a create-a-group link.

## Checks

```bash
npm test          # service-layer tests on in-memory Postgres
npm run lint
npx tsc --noEmit
npm run build
```

## Layout

- `src/db/schema.ts`: tables. `drizzle/`: migrations (`npm run db:generate` after schema changes).
- `src/server/`: all rules (sign-in, groups, boards). Route handlers in `src/app/api/` stay thin.
- `src/lib/shuffle.ts`, `src/lib/lines.ts`: the fair shuffle and bingo lines.
- `src/components/`, `src/app/`: screens. Every screen loads its data from the API in the browser.

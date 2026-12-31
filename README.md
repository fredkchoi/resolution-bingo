# resolution-bingo

Family New Year's resolution bingo. See [docs/PLAN.md](docs/PLAN.md).

## Run locally

```bash
npm install
cp .env.example .env.local   # then fill in values
npm run db:migrate           # needs a Postgres database at DATABASE_URL
npm run dev                  # http://localhost:3000
npm test
```

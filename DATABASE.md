# Database: Supabase Postgres (Prisma)

The backend stores its data in Supabase Postgres. MongoDB is no longer used; Mongoose is kept only to
describe the models. See `utils/pg/README.md` for how this works.

## Environment

| Variable | Value |
|---|---|
| `DATABASE_URL` | Supabase **Transaction pooler**, port 6543, ending in `?uselibpqcompat=true&sslmode=require` (used by the running app) |
| `DIRECT_URL` | Supabase **Session pooler**, port 5432, ending in `?sslmode=require` (used by `prisma migrate`) |

Get both from Supabase Dashboard → Connect. Do not use the `db.<ref>.supabase.co` host: it is IPv6-only.
`MONGO_DB_URL` is no longer needed. See `.env.example`.

## Deploy

```bash
npm install          # also runs `prisma generate`
npm run db:migrate   # apply new migrations (safe to run on every deploy)
npm start
```

## Everyday commands

| Command | What it does |
|---|---|
| `npm test` | Run all tests on an in-process Postgres (PGlite); no external database needed |
| `npm run db:status` | Show which migrations are applied |
| `npm run db:studio` | Browse the data in Prisma Studio |
| `npm run seed:pricing -- --apply` | Seed the plan catalog |
| `node --import ./utils/pg/scriptRuntime.js scripts/<name>.js` | Run any script in `scripts/` against Postgres |

## Changing a model

1. Edit the Mongoose model in `model/` as before.
2. `npm run prisma:schema` (regenerates `prisma/schema.prisma` and `prisma/meta.json`).
3. Create a migration: `npx prisma migrate dev --name <change>` (or `npx prisma migrate diff` for SQL only).
4. `npm test`, then commit the model, schema, meta and migration together.

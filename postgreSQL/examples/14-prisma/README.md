# shop-prisma: Prisma 7 example

The Prisma half of [Chapter 14](../../14-ORM-and-Migrations.md): the chapter 13 shop as Prisma models, with
migrations (including hand-written SQL), an idempotent seed and runnable demos.

Requires **Node.js 20.19+** (Prisma 7) and PostgreSQL 17 (the `pg-learn` container from 00-README.md section 6).
`prisma migrate dev` creates a temporary *shadow database*, so the role needs `CREATEDB` (the `dev` superuser has it).

```bash
docker exec pg-learn psql -U dev -d learn -c 'CREATE DATABASE shop_prisma'
npm install
export DATABASE_URL=postgresql://dev:devpassword@localhost:5432/shop_prisma
npx prisma generate          # writes the client to src/generated/prisma (git-ignored)
npm run migrate:deploy       # applies prisma/migrations/*
npm run seed                 # idempotent upserts
npm run demo                 # types, queries, nested writes, errors, raw SQL
npm run demo:queries         # N+1 vs include, with the SQL that Prisma sends
npm run demo:race            # read-then-write vs atomic update under concurrency
```

```text
prisma/schema.prisma         models, enums, indexes, relations
prisma/migrations/           generated SQL + two hand-written migrations
prisma/seed.ts               seed data (prisma db seed)
prisma.config.ts             Prisma 7 config: schema, migrations, seed, datasource URL
src/db.ts                    PrismaClient with the pg driver adapter
```

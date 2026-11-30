# shop-api: Express 5 + node-postgres example

The complete, tested API from [Chapter 13](../../13-PostgreSQL-with-Node.js.md).

## Run it

```bash
# 1. PostgreSQL 17 in Docker: the pg-learn container from 00-README.md section 6
#    (user dev, password devpassword, port 5432)

# 2. Schema and seed data (drops and recreates the database api_dev)
docker exec -i pg-learn psql -U dev -d learn < ../../sql/13-api-schema.sql

# 3. Install and start (Node.js 18.18 or newer)
npm install
export DATABASE_URL=postgresql://dev:devpassword@localhost:5432/api_dev
npm run dev                 # http://localhost:3000

# 4. Tests (reload the schema first: they expect the seed data)
docker exec -i pg-learn psql -U dev -d learn < ../../sql/13-api-schema.sql
npm test                    # 9 tests

# 5. Optional
npm run migrate                     # applies migrations/*.sql
npx tsx scripts/injection-demo.ts   # SQL injection, safely demonstrated
npx tsx scripts/listen-demo.ts      # LISTEN / NOTIFY
```

## Layout

```text
src/
  config.ts                 environment variables, validated with Zod
  db.ts                     the Pool, type parsers, query() and withTransaction()
  errors.ts                 HttpError and database error -> HTTP status mapping
  validation.ts             request schemas (Zod)
  repositories/products.ts  CRUD, keyset pagination, search, CSV export (COPY)
  repositories/orders.ts    placing an order in one transaction
  app.ts                    Express routes and the error middleware
  server.ts                 listen + graceful shutdown
test/api.test.ts            integration tests against the real database
scripts/migrate.ts          a minimal migration runner (npm run migrate)
scripts/injection-demo.ts   SQL injection, demonstrated on a temporary table
scripts/listen-demo.ts      LISTEN / NOTIFY
migrations/                 plain SQL migrations applied by scripts/migrate.ts
```

## Endpoints

```text
GET    /health
GET    /products?limit=20&cursor=...&q=...&sort=newest|price_asc|price_desc
GET    /products/export.csv
GET    /products/:id
POST   /products            {"sku","name","price","stock"?,"tags"?}
PATCH  /products/:id        any subset of the fields above
DELETE /products/:id
POST   /orders              {"customerId", "items":[{"productId","quantity"}]}
GET    /orders/:id
```

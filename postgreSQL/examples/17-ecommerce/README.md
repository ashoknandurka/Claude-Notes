# shop-ecommerce: the capstone project

Database and API of [Chapter 17](../../17-Real-World-Database-Project.md). Node.js 18.18+, PostgreSQL 17
(the `pg-learn` container from 00-README.md section 6).

```bash
docker exec pg-learn psql -U dev -d learn -c 'CREATE DATABASE ecommerce'
npm ci
export OWNER_URL=postgresql://dev:devpassword@localhost:5432/ecommerce      # owns the schema
export DATABASE_URL=postgresql://shop_api:api-pw@localhost:5432/ecommerce   # restricted API role
export WEBHOOK_SECRET=change-me-please
npm test               # recreates the schema, then 20 integration tests
npm run db:reset       # DESTROYS and recreates schema "shop"
npm run dev            # API on http://localhost:3000
npm run worker         # expires unpaid orders, delivers the outbox

# optional: 300,000 orders, then the reports
docker exec -i pg-learn psql -U dev -d ecommerce < db/load-test.sql
docker exec -i pg-learn psql -U dev -d ecommerce < db/reports.sql
```

**Lab only:** authentication is a plain `x-customer-id` header, passwords are examples, and there is no real
payment provider or rate limiting. Replace those before exposing it.

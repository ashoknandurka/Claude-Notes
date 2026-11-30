// Prisma 7 configuration: where the schema and migrations live, and how the CLI connects.
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // process.env (not env()) so that `prisma generate` also works in CI builds without a database URL.
    url: process.env.DATABASE_URL,
  },
});

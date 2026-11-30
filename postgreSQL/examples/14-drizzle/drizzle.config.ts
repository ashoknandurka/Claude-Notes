import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',                                   // generated SQL migrations
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,                                       // ask before destructive statements (push)
});

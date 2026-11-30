// One PrismaClient per process. Prisma 7 talks to PostgreSQL through a driver adapter (here: pg).
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL!, max: 10 });

export const prisma = new PrismaClient({
  adapter,
  log: process.env.LOG_SQL ? [{ emit: 'event', level: 'query' }] : [],
});

if (process.env.LOG_SQL) {
  prisma.$on('query', (e) => console.log(`[sql] ${e.query}  params=${e.params}`));
}

// One pg.Pool per process; Drizzle wraps it. Drizzle runs on top of the pg driver from chapter 13.
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
export const db = drizzle(pool, { schema, logger: !!process.env.LOG_SQL });

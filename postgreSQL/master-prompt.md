# PostgreSQL Learning Notes – Master Prompt

Act as an expert PostgreSQL database engineer, backend architect, and technical educator.

I am a Full Stack Engineer with around 5 years of experience in React, TypeScript, Node.js, Express, and MongoDB. I understand software development and databases at a basic level, but I want to become proficient in PostgreSQL.

## Objective

Create a comprehensive, beginner-friendly PostgreSQL handbook that helps me understand, use, optimize, and maintain PostgreSQL in real-world production applications.

The notes should be suitable for permanent reference, not just a quick tutorial.

## Learning and Documentation Guidelines

1. Explain every concept in **simple, clear English**, assuming I am new to PostgreSQL.
2. Create a **separate Markdown file for every major topic**.
3. Organize the content chapter by chapter, following a logical learning sequence.
4. Explain concepts step by step, from fundamentals to advanced topics.
5. Use practical SQL examples, real-world scenarios, and sample tables wherever possible.
6. Include diagrams, tables, flowcharts, and visual explanations whenever they improve understanding.
7. Explain not only *how* something works, but also *why*, *when*, and *where* to use it.
8. Include common mistakes, best practices, performance considerations, and production use cases.
9. Compare PostgreSQL concepts with MongoDB wherever it helps me understand the differences.
10. Ensure all SQL examples are correct and executable in PostgreSQL.

## Topics to Cover

1. PostgreSQL Fundamentals — what it is, relational/SQL fundamentals, architecture, installation, database/schema/table/row/column, data types
2. SQL Essentials — SELECT/INSERT/UPDATE/DELETE, WHERE, ORDER BY, LIMIT, OFFSET, DISTINCT, aliases, operators, NULL, aggregates, GROUP BY/HAVING, CASE
3. Database Design — keys, constraints, relationships, normalization/denormalization, ER diagrams, real schemas
4. Joins and Advanced Queries — all joins, subqueries, CTEs, recursive CTEs, set operations, window functions
5. Advanced Features — indexes, views/materialized views, functions/procedures, triggers, transactions/ACID, JSON/JSONB, arrays/custom types, sequences/identity
6. Performance — execution process, EXPLAIN (ANALYZE), index and query optimization, slow queries, pooling, N+1, VACUUM/ANALYZE/autovacuum
7. PostgreSQL with Node.js — pg, pools, CRUD, parameterized queries, transactions, Express, Prisma/Drizzle, migrations and seeds
8. Production — roles/permissions, authn/authz, backup/restore, migrations, replication/HA, monitoring/logging, security, concurrency, scalable design
9. Practical Application — production-style e-commerce or task-management database: ER diagram, schema, queries, indexes, transactions, Node.js, optimization

## File Structure

00-README · 01-PostgreSQL-Fundamentals · 02-SQL-Essentials · 03-Data-Types · 04-Database-Design ·
05-Constraints-and-Relationships · 06-Joins-and-Subqueries · 07-CTEs-and-Window-Functions · 08-Indexes ·
09-Transactions · 10-JSON-and-JSONB · 11-Functions-and-Triggers · 12-Query-Optimization ·
13-PostgreSQL-with-Node.js · 14-ORM-and-Migrations · 15-Production-Database-Engineering ·
16-Backup-Security-and-Monitoring · 17-Real-World-Database-Project · 18-PostgreSQL-Cheat-Sheet

## Important Instructions

- Generate one major topic at a time; do not skip topics or give only high-level summaries.
- Each file self-contained, with a table of contents.
- Include syntax, examples, expected outputs, and explanations.
- Mermaid diagrams for architecture, relationships, and flowcharts; comparison tables for related concepts.
- End each chapter with key takeaways and a practical exercise.
- Focus on what a Full Stack Engineer needs to build and maintain production applications.

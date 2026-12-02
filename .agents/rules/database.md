---
trigger: model_decision
description: Apply when creating, altering, or indexing database tables, schemas, ORMs (Prisma/Drizzle/SQLAlchemy), or SQL migrations.
---
# Database & Schema Standards
- Never drop or rename existing production columns in a single step; use backward-compatible additive migrations first.
- Add explicit indexes on all foreign keys and columns used in frequent `WHERE`, `JOIN`, or `ORDER BY` clauses.
- Include `created_at` and `updated_at` timestamps and explicit foreign key `ON DELETE` constraints on relational tables.
- Keep migrations atomic, reversible, and free of long-running table locks.

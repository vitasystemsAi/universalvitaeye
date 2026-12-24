---
name: database-migration
description: Safely design, generate, and verify a backward-compatible database schema change or migration.
---
# Database Migration Workflow

Follow these steps in order:

1. **Review Current Schema:** Read only the relevant schema/model file(s) for the affected entities.
2. **Check Backward Compatibility:** Verify that new columns are nullable or have safe defaults, and that required indexes/foreign keys are defined.
3. **Generate Migration:** Run the project's migration generator CLI and inspect the generated SQL/migration file to confirm no unintended drops or destructive locks exist.
4. **Verify:** Apply the migration to the local dev/test database and run targeted model/repository tests. Report the exact migration filename and verification command in <=4 bullets.

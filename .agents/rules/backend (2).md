---
trigger: glob
globs: ["src/api/**", "src/server/**", "server/**", "backend/**", "routes/**", "controllers/**"]
---
# Backend & API Standards
- Validate all incoming request bodies, query params, and headers at the route boundary (e.g., Zod, Pydantic) before running business logic.
- Use parameterized queries or ORM bindings exclusively; never interpolate user input into raw SQL.
- Prevent N+1 database queries by batching lookups or using explicit joins/eager loading.
- Return standardized HTTP status codes and structured error payloads without leaking stack traces or internal DB errors.
- Ensure background jobs, webhooks, and payment/state mutations are idempotent.

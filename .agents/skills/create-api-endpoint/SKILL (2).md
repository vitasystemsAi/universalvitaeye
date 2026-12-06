---
name: create-api-endpoint
description: Scaffold a production-ready API endpoint with input validation, service layer separation, error handling, and a targeted test.
---
# Create API Endpoint Workflow

Follow these steps in order without modifying unrelated files:

1. **Inspect Existing Patterns:** Read 1 existing route + service file in the target module to match auth middleware, validation library, and response envelope conventions.
2. **Define Schema & Contract:** Create or update the request/response validation schema first.
3. **Implement Service & Route:**
   - Keep route handlers thin (parse input -> call service -> return HTTP response).
   - Keep business logic and database queries inside the service/repository layer.
4. **Add Targeted Verification:** Add or update 1 focused unit/integration test covering happy path, validation failure (400), and unauthorized/not-found cases.
5. **Verify:** Run only the targeted test file and typechecker (`tsc --noEmit` or `pytest <test_file>`). Summarize changes in <=4 bullets.

---
trigger: glob
globs: ["src/components/**", "src/app/**", "app/**/*.tsx", "pages/**/*.tsx", "components/**"]
---
# Frontend & UI Standards
- Reuse existing UI primitives, hooks, and design tokens before creating new components.
- Keep components focused and small; colocate state close to where it is consumed rather than lifting unnecessarily.
- Handle loading, empty, and error states explicitly for every async data boundary.
- Avoid unnecessary `useEffect` chains; derive state during render whenever possible.

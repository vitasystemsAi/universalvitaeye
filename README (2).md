# Google Antigravity — Senior Developer & Low-Token Setup

Drop the contents of this folder into the root of your project repository so Antigravity operates with strict architectural rigor while keeping token burn minimal.

## Included Architecture

```text
your-project/
├── GEMINI.md                                    # Always-on core engineering & token rules (~55 lines)
├── .gitignore                                   # Excludes heavy folders & lockfiles from agent indexing
└── .agents/
    ├── rules/
    │   ├── backend.md                           # Triggered ONLY when touching API/server files (glob)
    │   ├── frontend.md                          # Triggered ONLY when touching UI components (glob)
    │   └── database.md                          # Triggered ONLY on schema/migration tasks (model_decision)
    └── skills/
        ├── create-api-endpoint/
        │   └── SKILL.md                         # On-demand workflow (/create-api-endpoint)
        └── database-migration/
            └── SKILL.md                         # On-demand workflow (/database-migration)
```

## Quick Setup (2 Minutes)

1. Copy `GEMINI.md` and the `.agents/` folder into the root of your Git repository.
2. Merge the entries in `.gitignore` into your existing project `.gitignore` so Antigravity never wastes tokens scanning `node_modules/`, `.venv/`, build outputs, or lockfiles.
3. Open Antigravity, click **`...`** at the top of the agent panel -> **Customizations** -> **Rules & Skills**, and confirm all rules and skills show active triggers with zero warnings.
4. For multi-file tasks, start your prompt with `/plan` so Antigravity outputs a lightweight plan for your approval before editing files.

## Summary
- Describe the RouteSphere change and linked assessment or issue.

## Checklist
- [ ] Backend unit & Supertest integration tests pass (`npm --prefix backend test`)
- [ ] Python FastAPI pytest suite passes (`pytest` in `py/`)
- [ ] Web typecheck, lint, and production build pass (`npm --prefix web run build`)
- [ ] Forward-only migrations added for any schema changes (never edited past migrations)
- [ ] No secrets or credentials committed

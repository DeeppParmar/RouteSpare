# Git Workflow & Hotfix Procedure (Assessment 10)

## Branch Protection & Review Rules
- `main` requires passing `RouteSphere CI` checks (`python-service`, `backend-api`, `web-ui`, `secret-and-migration-check`).
- Schema changes must be added as new numbered files under `db/migrations/` (never modify applied SQL files; `migrate.ts` enforces SHA-256 checksums).
- Release tags follow `vMAJOR.MINOR.PATCH` (e.g. `v1.0.0`).

## Hotfix Procedure
1. Branch from the release tag or `main`: `git checkout -b hotfix/gps-projection-guard`
2. Add a failing regression test first in `backend/src/tests/api.test.ts` or `py/tests/test_py_service.py`.
3. Apply the minimal fix, run all test suites, and open a PR using `.github/PULL_REQUEST_TEMPLATE.md`.
4. Tag the patched release (`git tag -a v1.0.1 -m "Hotfix: ..."`).

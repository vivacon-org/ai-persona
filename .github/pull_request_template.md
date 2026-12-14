## Summary
<!-- Briefly describe what this PR changes and why -->

## Checklist
- [ ] `node scripts/cf-check.mjs` passes locally (`client/` + `server/` typecheck, unit & `architecture.test.ts`, worker tests)
- [ ] Followed standalone `client/` & `server/` and Clean Architecture rules in [AGENTS.md](../AGENTS.md)
- [ ] No secrets, `.env` values, or real Instagram/Facebook account publishing in code or tests
- [ ] Any new `server/` database table/column changes were added via a new file in `server/migrations/`

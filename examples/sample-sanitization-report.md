# Sanitization Report: my-webapp

**Date:** YYYY-MM-DD
**Auditor:** opensource-sanitizer v1.0.0
**Verdict:** PASS WITH WARNINGS

## Summary
| Category | Status | Findings |
|----------|--------|----------|
| Secrets | PASS | 0 findings |
| PII | PASS | 0 findings |
| Internal References | PASS | 0 findings |
| Dangerous Files | PASS | 0 findings |
| Config Completeness | WARN | 2 findings |
| Git History | PASS | 0 findings |
| Unreadable Files | WARN | 2 findings |

## Critical Findings (Must Fix Before Release)
None.

## Warnings (Review Before Release)
1. **[CONFIG]** `src/config.ts:12` — Port 3000 is hardcoded. Consider making it configurable via `PORT` env var (already in .env.example, but code doesn't read it).
2. **[CONFIG]** `.env.example` lists `LOG_LEVEL` but no code references it. May be unused — consider removing or documenting.

## Unreadable Files

**Unreadable count: 2**

- 1 image/png
- 1 PDF

The pipeline gate acts on this count, not on the verdict. The paths are in
`my-webapp.UNREADABLE_FILES.txt`, beside the project directory, and this section carries no
filenames. A person must open each file before release.

## .env.example Audit
- Variables in code but NOT in .env.example: None
- Variables in .env.example but NOT in code: `LOG_LEVEL` (may be unused)

## Recommendation
Project passes critical checks. Review 2 warnings and open the 2 unreadable files before release. The hardcoded port is minor — document it in CLAUDE.md.

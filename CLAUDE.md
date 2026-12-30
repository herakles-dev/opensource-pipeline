# opensource-pipeline

**Stack:** Claude Code Skills + Agents (Markdown)
**Purpose:** Safely open-source any project through automated secret stripping, sanitization, and packaging.

## What
A 3-agent pipeline for Claude Code that takes any private project and makes it safely open-sourceable. Strips secrets, verifies sanitization, generates professional docs (CLAUDE.md, setup.sh, README, LICENSE, CONTRIBUTING).

## Quick Start

```bash
./setup.sh                          # Install skill + agents into ~/.claude/
claude                              # Open Claude Code
# Then say: /opensource fork my-project
```

## Architecture

```
plugin/skills/opensource/SKILL.md      # Orchestrator — routes commands, chains agents
plugin/agents/opensource-forker.md     # Stage 1: Copy, strip secrets, replace refs
plugin/agents/opensource-sanitizer.md  # Stage 2: Independent audit (read-only)
plugin/agents/opensource-packager.md   # Stage 3: Generate CLAUDE.md, setup.sh, README
```

**Flow:** User -> Skill (orchestrator) -> Forker -> Sanitizer -> Packager -> User review -> GitHub

## Commands

```bash
/opensource fork PROJECT            # Full pipeline
/opensource verify PROJECT          # Run sanitizer only
/opensource package PROJECT         # Run packager only
```

```bash
(for t in tests/skills/*.test.js; do node "$t" || exit 1; done)   # Run the tests (Node 18+, bash, git, rsync)
```

## Key Files

```
plugin/skills/opensource/SKILL.md      Main skill — the entry point (routes to agents)
plugin/agents/opensource-forker.md     Copies project, strips secrets, generates .env.example
plugin/agents/opensource-sanitizer.md  Scans for leaked secrets, PII, internal refs
plugin/agents/opensource-packager.md   Generates CLAUDE.md, setup.sh, README, LICENSE, CONTRIBUTING
setup.sh                               One-command installer
plugin/.claude-plugin/plugin.json      Plugin manifest, for installing through a marketplace
tests/skills/*.test.js                 Run the main shell blocks from the files above, and check the patterns and the plugin manifest
```

## How It Works

1. **Forker** copies the files git tracks, strips secrets (API keys, tokens, passwords), replaces internal references (domains, paths, IPs) with placeholders, generates `.env.example`
2. **Sanitizer** independently audits the fork — 7 scan categories, PASS/FAIL verdict
3. **Packager** generates professional open-source packaging — CLAUDE.md, setup.sh, README, LICENSE, CONTRIBUTING, issue templates
4. What changes after the fork is amended into the forker's one commit (files the project's `.gitignore` ignores stay out), and the sanitizer runs again on it
5. User reviews and approves; the publish step refuses anything but the commit the sanitizer scanned

## Customization

- Edit agent files in `~/.claude/agents/` to add your own internal reference patterns
- Edit `~/.claude/skills/opensource/SKILL.md` to add tracking integration or custom workflows
- Agents use `sonnet` model by default — change in frontmatter if needed

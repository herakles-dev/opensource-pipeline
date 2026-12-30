# opensource-pipeline

Safely open-source any project with Claude Code. A 3-agent pipeline strips secrets, audits the copy and writes the docs, so you can go from private repo to public GitHub in minutes. A version of it is merged into [affaan-m/ECC](https://github.com/affaan-m/ECC), one of the most-starred repositories on GitHub.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Why

Open-sourcing a project is scary. Did you catch every API key? Every hardcoded password? Every internal domain reference? Every `.env` file?

This pipeline automates the boring, error-prone parts:

- **Forker agent** strips secrets, replaces internal references, generates `.env.example`
- **Sanitizer agent** independently audits the fork (secrets, PII, internal refs, dangerous files, git history)
- **Packager agent** generates `CLAUDE.md`, `setup.sh`, `README.md`, `LICENSE`, `CONTRIBUTING.md`, and GitHub issue templates

The sanitizer would rather raise a false alarm than miss something. It can still miss things, so look through the files before you publish.

## Quick Start

```bash
git clone https://github.com/herakles-dev/opensource-pipeline.git
cd opensource-pipeline
./setup.sh
```

That's it. The installer copies the skill and agents into your `~/.claude/` directory, or into `CLAUDE_CONFIG_DIR` if you set it. To uninstall, delete `skills/opensource/` and the three `agents/opensource-*.md` files there.

Then open Claude Code in any project:

```bash
cd ~/my-private-project
claude
# Say: /opensource fork .
```

### Or install it as a plugin

In Claude Code 2.1.275 or later:

```
/plugin install opensource-pipeline --marketplace herakles-dev/claude-plugins
```

Installed this way, the command is `/opensource-pipeline:opensource fork my-project` and the agents are named `opensource-pipeline:opensource-forker` and so on.

## Prerequisites

- [Claude Code](https://claude.ai/code) (the CLI: `npm install -g @anthropic-ai/claude-code`). It needs a local shell, `git` and `gh`, so it does not work in Claude chat
- `git`
- `gh` (GitHub CLI) — for publishing repos
- `rsync` — for the packager's test copy

## How It Works

```
/opensource fork my-project
        |
        v
  +-----------+     +-------------+     +------------+
  |  Forker   | --> | Sanitizer   | --> | Packager   |
  |           |     |             |     |            |
  | - Copy    |     | - Secrets   |     | - CLAUDE.md|
  | - Strip   |     | - PII       |     | - setup.sh |
  | - Replace |     | - Internal  |     | - README   |
  | - .env    |     | - Files     |     | - LICENSE  |
  +-----------+     | - Git hist  |     | - CONTRIB  |
        |           +-------------+     +------------+
        |                 |                    |
        v                 v                    v
   FORK_REPORT    SANITIZATION_REPORT    Ready to publish
                  (PASS/FAIL/WARN)
```

### Pipeline Stages

**Stage 1: Fork** — Copies the files git tracks, as they are in your directory now, and lists the untracked files it left out (not the ones git ignores). If the project is not a git repository it asks first, then copies everything in the directory. It leaves out `.env` files, `.claude/`, `secrets/` and `.secrets/`, and tells you. You can ask for a file to be added back, but not a `.env`. It scans for secrets using regex patterns (API keys, AWS creds, JWT tokens, private keys, DB connection strings, OAuth secrets), replaces internal references (domains, paths, IPs, usernames) with configurable placeholders, and generates `.env.example`.

**Stage 2: Sanitize** — Independent read-only audit. Scans 7 categories: secrets, PII, internal references, dangerous files, configuration completeness, git history, and unreadable (binary) files. Produces a PASS/FAIL/WARN verdict. A single critical finding blocks release until it is fixed, or until you accept that one finding as a false alarm.

**Stage 3: Package** — Analyzes the project stack and generates professional open-source packaging: `CLAUDE.md` (so Claude Code users can be productive immediately), `setup.sh` (one-command bootstrap), `README.md`, `LICENSE`, `CONTRIBUTING.md`, and GitHub issue templates.

### One commit, and only the one that was scanned

The publish step runs `gh repo create --push`, which sends commits, not the working tree. So the pipeline keeps a single commit:

- What changes after the fork (a secret the sanitizer caught and you fixed, the packager's files) is amended into the forker's commit. An amend leaves a removed secret out of history. A second commit on top would publish it.
- After packaging it checks that the generated files are in that commit. A project `.gitignore` that ignores `CLAUDE.md` or `.env*` would otherwise leave them out without a word.
- The sanitizer runs again after packaging, against what will be published.
- The push is refused unless the tree is clean, there is exactly one commit, and HEAD is the commit the sanitizer scanned.

The pipeline keeps `FORK_REPORT.md` and `SANITIZATION_REPORT.md` out of that commit, and the push is refused if either is in it.

One limit: the guard compares commits, and the scans read the working tree. If a `.gitattributes` rule makes git store a file in a different encoding from the one on disk (`working-tree-encoding`), the scans read one form and the push sends the other. The sanitizer's git-history check reads the committed form, unless a `-diff` or `binary` attribute on the same file hides it from that check too.

### Files the scan cannot read

The pattern scans only match text. A credential inside a spreadsheet, a PDF or an archive can be invisible to them. The sanitizer counts the files that do not read as text, reports a tally by type, and writes the paths to `<staging-dir>.UNREADABLE_FILES.txt` beside the staging directory. The full pipeline stops until you confirm you have opened them. One logo or font is enough to trigger it, so expect to be asked. If a permission check refuses the scan, the count is reported as unknown and the pipeline stops there too.

## Commands

| Command | What It Does |
|---------|-------------|
| `/opensource fork PROJECT` | Full pipeline: fork + sanitize + package |
| `/opensource verify PROJECT` | Run sanitizer on any repo (check for leaked secrets) |
| `/opensource package PROJECT` | Generate CLAUDE.md + setup.sh + README for any project |
| `/opensource list` | Show all staged projects and their pipeline progress |
| `/opensource status PROJECT` | Show fork and sanitization reports for a staged project |

You can also just say "open source this project" or "make this public" in Claude Code.

### Example prompts

- `/opensource verify ~/code/my-api` scans a repo you already have and writes `SANITIZATION_REPORT.md` into it. It publishes nothing, so it is the easiest one to try first. A repo with more than one commit gets a FAIL even if no secrets turn up, because a release should be a single clean commit.
- `/opensource package ~/code/my-api` writes `CLAUDE.md`, `setup.sh`, a license, a contributing guide and issue templates into that project, and adds to the README. It keeps files that already exist. It asks for the license, GitHub owner and description first. It may run the `setup.sh` it wrote and start your app to test them. It is told to do that in a temporary copy and leave your `.env` alone.
- `/opensource fork my-project` runs the full pipeline on a copy in `~/opensource-staging/` and asks before it creates the public repo. It stops if a copy with that name is already there.

If you installed it as a plugin, start the commands with `/opensource-pipeline:opensource` instead of `/opensource`.

## What Gets Detected

The patterns are in `agents/opensource-sanitizer.md`. They cover:

### Secrets
- Common ways of giving a password, token, API key or secret a literal value. It usually fails if the value has a letter and a digit in it, and most others are a warning. Some spellings are missed, such as XML tags and command-line flags
- URLs with a username and password in them: Postgres, MySQL, MongoDB, Redis, AMQP and `https://`
- Private keys, JWT tokens and `Authorization: Bearer` values
- Key formats of AWS, GitHub, GitLab, Google, OpenAI, Anthropic, Stripe (live keys), Slack, Telegram, Discord, npm, PyPI, Hugging Face, DigitalOcean, Azure storage, SendGrid and Mailgun

### PII
- Personal email addresses at the common free providers (gmail, yahoo, etc.)
- Private IP addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
- SSH connection strings with an IP address

### Internal References
- Home directory paths on Linux, macOS and Windows
- References to a `.secrets/` directory

No pattern finds phone numbers, addresses at your own domain, internal domain names or a secret in a format not listed here. The agents may notice them while reading, but don't count on it. Look through the file list and the files before you say yes.

### Dangerous Files
- `.env` files (all variants)
- Private keys (`.pem`, `.key`, `.p12`)
- Credential files
- Session state

## Privacy

I don't collect anything. There is no server, analytics or account behind this. It is a set of markdown instructions that Claude Code follows on your machine.

**What leaves your machine**

- The agents run inside Claude Code, so what they read goes to the model you use there, under that provider's terms. That includes your source files, a `.env` if there is one, and the git history the sanitizer checks. A secret in any of those can reach the model, with `verify` too. For Anthropic's models, see [Claude Code data usage](https://code.claude.com/docs/en/data-usage).
- `gh api user` looks up your GitHub username if you don't give one. This happens before anything is published.
- `gh repo create --public --push` publishes the staged copy to the GitHub account or org you chose, after you say yes. The commit carries the name and email from your git config. The scan does not check those, but you are shown them before you say yes.
- If the packager tests the `setup.sh` it wrote, that script can download your project's dependencies from their package registry. If it starts your app, the app can use the network the way it normally does.

**What stays on your machine**

- The staged copy and its two reports, in `~/opensource-staging/`. `verify` and `package` write into the project you point them at, and `verify` replaces a `SANITIZATION_REPORT.md` left there by an earlier run.
- `<project-dir>.UNREADABLE_FILES.txt`, next to the project directory, if some files could not be read as text.
- For the history check, the sanitizer writes the repo's full git history to a temp file, and is told to delete it when done.
- If the packager tests its work, a temporary copy of the project without your `.env` files. Other files, including any that hold secrets, can end up in that copy. It is told to delete the copy when done.
- Claude Code's own session history, which can hold what the agents read.

The staged copy, the reports and the file list stay there after a run, unless you abort it. Delete them when you no longer need them.

**What it runs**

`cp` and `rsync` to copy, `git` to list, commit and check history, `gh` for the two GitHub steps, and standard shell tools such as `find`, `grep` and `file` to scan. The packager may also run the `setup.sh` it wrote and start your app in a temporary copy, to check that both work. The agents have shell access through Claude Code, so your permission settings there apply.

## Customization

### Add Your Own Patterns

Edit `~/.claude/agents/opensource-forker.md` to add domain/path patterns specific to your organization:

```markdown
## Step 4: Internal Reference Replacement

| Pattern | Replacement |
|---------|-------------|
| `mycompany.internal` | `your-domain.com` |
| `/home/deploy/` | `/home/user/` |
```

### Change the Model

Each agent uses `sonnet` by default. Change in the YAML frontmatter:

```yaml
model: opus  # or haiku for faster/cheaper runs
```

## Project Structure

```
opensource-pipeline/
  .claude-plugin/plugin.json             # Plugin manifest (icon.png beside it)
  CLAUDE.md                              # Claude Code context
  README.md                              # This file
  LICENSE                                # MIT
  CONTRIBUTING.md                        # How to contribute
  setup.sh                              # One-command installer
  skills/opensource/SKILL.md             # Orchestrator skill
  agents/
    opensource-forker.md                 # Stage 1: Fork & strip
    opensource-sanitizer.md              # Stage 2: Audit
    opensource-packager.md               # Stage 3: Package
  tests/skills/                          # Run the main shell blocks against throwaway directories, and check the patterns and the manifest
  examples/
    sample-fork-report.md               # Example forker output
    sample-sanitization-report.md        # Example sanitizer output
  .github/ISSUE_TEMPLATE/
    bug_report.md
    feature_request.md
  .github/workflows/test.yml             # Runs the tests on Linux and macOS
```

## Using with Claude Code

This project includes a `CLAUDE.md` file that gives Claude Code full context. Just open the project in Claude Code:

```bash
claude    # Start Claude Code — it reads CLAUDE.md automatically
```

## Upgrading

Earlier versions could publish a commit the sanitizer had not scanned. The packaging files would be left out of it, and a secret fixed after the sanitizer flagged it could still be pushed. `setup.sh` copies files into `~/.claude/`, so an old install keeps the old behavior until you update it:

```bash
git pull
./setup.sh
```

This overwrites the installed skill and agent files, so copy out any patterns you added to them first. If you installed it as a plugin, update it with `claude plugin update opensource-pipeline@herakles-plugins` instead.

If `~/.claude/skills/opensource/SKILL.md` does not contain the words "accepted by name", it is an old version. If you published a repo with it after fixing something the sanitizer flagged, look for that value in the repo's history and rotate it if it is there.

Earlier versions also copied the whole project directory, so a draft or an export you never committed could be published, and they could mix two projects with the same name. If you published a repo with one, look through its file list.

## Tests

Four of the test files extract the shell blocks that matter most (the forker's copy and commit, the staging check, the fold-in, the generated-files check, the packager's test copy, the publish guard and the unreadable-files scan) and run them against throwaway directories, with `gh` stubbed so nothing is published. The other blocks are not tested. A fifth runs the secret patterns against made-up secrets and ordinary code. A sixth checks the plugin manifest against what the docs say.

```bash
(for t in tests/skills/*.test.js; do node "$t" || exit 1; done)
```

They need Node 18 or later, `bash`, `git` and `rsync`. The workflow in `.github/workflows/test.yml` runs them on Linux and macOS.

## Credits

This pipeline was first merged into [affaan-m/ECC](https://github.com/affaan-m/ECC), as [#1036](https://github.com/affaan-m/ECC/pull/1036) and [#2966](https://github.com/affaan-m/ECC/pull/2966). Two of the fixes here came from other people in that repo:

- Wen ([jwcastillo](https://github.com/jwcastillo)) found that the pipeline published a commit the sanitizer had not scanned, and fixed it in [ECC #3578](https://github.com/affaan-m/ECC/pull/3578), which landed through [#3654](https://github.com/affaan-m/ECC/pull/3654). That covers amending later changes into the one commit, the second scan after packaging, the publish guard, keeping the reports out of the commit, and running the full patterns over the git history. The tests for the fold-in and the publish guard came with it.
- [haelyra](https://github.com/haelyra) followed up on the publish guard and made the filename quoting in the unreadable-files step portable.

Their code is MIT licensed, and ECC's copyright line is kept in [LICENSE](LICENSE).

## Support

- Bugs, missed patterns and questions: [open an issue](https://github.com/herakles-dev/opensource-pipeline/issues).
- Security or privacy concerns, or anything you don't want in public: hello@herakles.dev.

Issues are public, so don't paste a real secret into one. Read through a report before you attach it. A sanitizer report can list file paths and the first characters of a secret, and a fork report can name your internal domains and paths.

## License

MIT — see [LICENSE](LICENSE)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md)

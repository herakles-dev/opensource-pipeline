# opensource-pipeline

Safely open-source any project with Claude Code. A 3-agent pipeline strips secrets, audits the copy and writes the docs, so you can go from private repo to public GitHub in minutes. A version of it is merged into [affaan-m/ECC](https://github.com/affaan-m/ECC), one of the most-starred repositories on GitHub.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**[Read how it works](plugin/README.md)**: the stages, the commands, [what it detects](plugin/README.md#what-gets-detected) and [privacy](plugin/README.md#privacy).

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

[Claude Code](https://claude.ai/code), `git`, `gh` (the GitHub CLI, for publishing) and `rsync` (for the packager's test copy). It needs a local shell, so it does not work in Claude chat.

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
  plugin/                                # What a plugin install gets, and nothing else
    README.md                            # How it works, what it detects, privacy, support
    LICENSE                              # Same as the one below
    .claude-plugin/plugin.json           # Plugin manifest (icon.png beside it)
    skills/opensource/SKILL.md           # Orchestrator skill
    agents/
      opensource-forker.md               # Stage 1: Fork & strip
      opensource-sanitizer.md            # Stage 2: Audit
      opensource-packager.md             # Stage 3: Package
  README.md                              # This file
  CLAUDE.md                              # Claude Code context for working on this repo
  CONTRIBUTING.md                        # How to contribute
  LICENSE                                # MIT
  setup.sh                               # Installs the skill and agents without the plugin system
  tests/skills/                          # Run the main shell blocks against throwaway directories, and check the patterns and the plugin folder
  examples/
    sample-fork-report.md                # Example forker output
    sample-sanitization-report.md        # Example sanitizer output
  .github/                               # Issue templates, and a workflow that runs the tests on Linux and macOS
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

Four of the test files extract the shell blocks that matter most (the forker's copy and commit, the staging check, the fold-in, the generated-files check, the packager's test copy, the publish guard and the unreadable-files scan) and run them against throwaway directories, with `gh` stubbed so nothing is published. The other blocks are not tested. A fifth runs the secret patterns against made-up secrets and ordinary code. A sixth checks the plugin folder: the manifest, what the docs say about it, and that it holds only the files a plugin directory accepts.

```bash
(for t in tests/skills/*.test.js; do node "$t" || exit 1; done)
```

They need Node 18 or later, `bash`, `git` and `rsync`. The workflow in `.github/workflows/test.yml` runs them on Linux and macOS.

## Credits

Two of the fixes came from [jwcastillo](https://github.com/jwcastillo) and [haelyra](https://github.com/haelyra). See [the full credits](plugin/README.md#credits).

## Support

[Open an issue](https://github.com/herakles-dev/opensource-pipeline/issues), or write to hello@herakles.dev about anything that should not be public. Don't paste a real secret into an issue.

## License

MIT — see [LICENSE](LICENSE)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md)

#!/usr/bin/env node
/**
 * Covers what this repo adds on top of the upstream publish-order fix:
 *   - the Step 5b check that the generated files are in the commit (a project .gitignore can
 *     leave them out without any message)
 *   - the forker commit block and the fold-in block stopping when `cd` fails, so they never
 *     run `git add -A` and commit in whatever repository the caller happens to be in
 *   - the packager's test copy leaving out the project's own .env
 *   - the forker copying only what git tracks, and never into a directory that holds something
 *   - the skill stopping when the staging directory is already there
 *
 * Run with: node tests/skills/opensource-pipeline-additions.test.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', 'plugin');
const SKILL_MD = path.join(ROOT, 'skills', 'opensource', 'SKILL.md');
const FORKER_MD = path.join(ROOT, 'agents', 'opensource-forker.md');
const PACKAGER_MD = path.join(ROOT, 'agents', 'opensource-packager.md');

function bashBlock(file, after) {
  const section = fs.readFileSync(file, 'utf8').split(after)[1];
  assert.ok(section, `${file} is missing "${after}"`);
  const block = section.match(/```bash\n([\s\S]*?)```/);
  assert.ok(block, `no bash block after "${after}" in ${file}`);
  return block[1];
}

const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
};

function sh(script, cwd) {
  return spawnSync('bash', ['-c', script], { cwd, encoding: 'utf8', env: ENV });
}

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: ENV });
  assert.strictEqual(r.status, 0, r.stderr);
  return r.stdout.trim();
}

const GENERATED = ['.env.example', 'CLAUDE.md', 'setup.sh', 'README.md', 'LICENSE', 'CONTRIBUTING.md'];

// A one-commit staging repo holding the generated files, made with a plain `git add -A`.
function staging(root, gitignore) {
  const dir = path.join(root, 'staging');
  fs.mkdirSync(dir);
  for (const f of GENERATED) fs.writeFileSync(path.join(dir, f), 'generated\n');
  if (gitignore) fs.writeFileSync(path.join(dir, '.gitignore'), gitignore);
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

function withTmp(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oss-additions-'));
  try {
    fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`  ✗ ${name}`);
    console.log('    ' + String(err.message).split('\n').join('\n    '));
  }
}

console.log('\n=== Testing opensource-pipeline additions ===\n');

if (process.platform === 'win32') {
  console.log('  - skipped: bash blocks on Windows');
  console.log('\nPassed: 0');
  console.log('Failed: 0');
  process.exit(0);
}

const check = bashBlock(SKILL_MD, 'made it into the commit:');
const foldIn = bashBlock(SKILL_MD, 'Fold changes in with:');
const step6 = bashBlock(FORKER_MD, '### Step 6: Clean Git History');
const stagingCheck = bashBlock(SKILL_MD, '#### Step 2: Create Staging Directory');
const forkCopy = bashBlock(FORKER_MD, '### Step 2: Create Staging Copy');
const testCopy = bashBlock(PACKAGER_MD, '### Step 8: Test in a Temporary Copy');

test('generated-files check prints nothing when every file is in the commit', () => {
  withTmp((root) => {
    const dir = staging(root);
    const r = sh(check.replaceAll('{STAGING_PATH}', dir), root);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout, '');
  });
});

test('generated-files check names the files a project .gitignore left out', () => {
  withTmp((root) => {
    const dir = staging(root, 'CLAUDE.md\n.env*\n');
    const tracked = git(dir, 'ls-files').split('\n');
    assert.ok(!tracked.includes('CLAUDE.md') && !tracked.includes('.env.example'), 'setup: both should be ignored');
    const r = sh(check.replaceAll('{STAGING_PATH}', dir), root);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.deepStrictEqual(r.stdout.trim().split('\n').sort(), ['not in the commit: .env.example', 'not in the commit: CLAUDE.md']);
  });
});

test('generated-files check is quiet again after git add -f and a fold-in', () => {
  withTmp((root) => {
    const dir = staging(root, 'CLAUDE.md\n.env*\n');
    git(dir, 'add', '-f', 'CLAUDE.md', '.env.example');
    const folded = sh(foldIn.replaceAll('{STAGING_PATH}', dir), root);
    assert.strictEqual(folded.status, 0, folded.stderr);
    const r = sh(check.replaceAll('{STAGING_PATH}', dir), root);
    assert.strictEqual(r.stdout, '');
    assert.strictEqual(git(dir, 'rev-list', '--count', 'HEAD'), '1');
  });
});

test('generated-files check does not report a file that was never generated', () => {
  withTmp((root) => {
    const dir = staging(root);
    fs.rmSync(path.join(dir, 'setup.sh'));
    git(dir, 'commit', '-q', '-a', '--amend', '--no-edit');
    const r = sh(check.replaceAll('{STAGING_PATH}', dir), root);
    assert.strictEqual(r.stdout, '');
  });
});

test('generated-files check accepts a file tracked under a different case', () => {
  // On a case-insensitive filesystem `test -e README.md` is true for a tracked Readme.md, so the
  // lookup in the index has to ignore case as well or the check could never be satisfied.
  withTmp((root) => {
    const dir = staging(root);
    git(dir, 'mv', 'README.md', 'Readme.md');
    git(dir, 'commit', '-q', '--amend', '--no-edit');
    fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), '/README.md\n');
    fs.writeFileSync(path.join(dir, 'README.md'), 'same file on macOS, an ignored sibling on Linux\n');
    const r = sh(check.replaceAll('{STAGING_PATH}', dir), root);
    assert.strictEqual(r.stdout, '');
  });
});

// A repository standing in for "wherever the agent happened to be" when a path is wrong.
function bystander(root) {
  const dir = path.join(root, 'bystander');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'tracked.txt'), 'x\n');
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'bystander commit');
  fs.writeFileSync(path.join(dir, 'private.txt'), 'must stay untracked\n');
  return dir;
}

test('fold-in stops when the staging path does not exist and leaves the current repo alone', () => {
  withTmp((root) => {
    const dir = bystander(root);
    const before = git(dir, 'rev-parse', 'HEAD');
    const r = sh(foldIn.replaceAll('{STAGING_PATH}', path.join(root, 'no-such-dir')), dir);
    assert.notStrictEqual(r.status, 0, 'the block should fail');
    assert.strictEqual(git(dir, 'rev-parse', 'HEAD'), before, 'the bystander commit was amended');
    assert.strictEqual(git(dir, 'ls-files'), 'tracked.txt', 'an untracked file was added');
  });
});

test('forker commit block stops when the target does not exist and leaves the current repo alone', () => {
  withTmp((root) => {
    const dir = bystander(root);
    const before = git(dir, 'rev-parse', 'HEAD');
    const r = sh(step6.replaceAll('TARGET_DIR', path.join(root, 'no-such-dir')), dir);
    assert.notStrictEqual(r.status, 0, 'the block should fail');
    assert.strictEqual(git(dir, 'rev-parse', 'HEAD'), before, 'a commit was made in the bystander repo');
    assert.strictEqual(git(dir, 'rev-list', '--count', 'HEAD'), '1');
    assert.strictEqual(git(dir, 'ls-files'), 'tracked.txt', 'an untracked file was added');
  });
});

// Runs the packager's copy block with TMPDIR inside `root`. On macOS mktemp may ignore TMPDIR, so the
// test that gets a copy removes it itself.
function makeCopy(root, project) {
  return spawnSync('bash', ['-c', testCopy.replaceAll('PROJECT_DIR', project)], {
    cwd: root, encoding: 'utf8', env: { ...ENV, TMPDIR: root },
  });
}

test('packager test copy has the project files and .env.example but no .env', () => {
  withTmp((root) => {
    const dir = path.join(root, 'my project');
    fs.mkdirSync(path.join(dir, 'api'), { recursive: true });
    for (const d of ['.venv', 'venv', 'node_modules', '.git']) fs.mkdirSync(path.join(dir, d));
    fs.chmodSync(dir, 0o755);
    const put = (rel, text) => fs.writeFileSync(path.join(dir, rel), text);
    put('.env', 'REAL=keep-me\n');
    put('.env.local', 'REAL=keep-me\n');
    put('api/.env', 'REAL=keep-me\n');
    put('.venv/marker', 'x\n');
    put('.env.example', 'REAL=placeholder\n');
    put('setup.sh', 'cp .env.example .env\n');
    const r = makeCopy(root, dir);
    assert.strictEqual(r.status, 0, r.stderr);
    const copy = r.stdout.trim();
    assert.ok(copy && path.resolve(copy) !== path.resolve(dir), 'the block should print the path of the copy');
    assert.deepStrictEqual(fs.readdirSync(copy).sort(), ['.env.example', 'api', 'setup.sh']);
    assert.deepStrictEqual(fs.readdirSync(path.join(copy, 'api')), []);
    // What the packager then does in the copy must not reach the project.
    assert.strictEqual(sh('bash setup.sh && rm -rf .venv .env', copy).status, 0);
    assert.strictEqual(fs.readFileSync(path.join(dir, '.env'), 'utf8'), 'REAL=keep-me\n');
    assert.ok(fs.existsSync(path.join(dir, '.venv', 'marker')));
    // The project's own permissions must not open the copy to other users.
    assert.strictEqual(path.basename(copy), 'copy');
    assert.strictEqual(fs.statSync(path.dirname(copy)).mode & 0o077, 0);
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });
  });
});

test('packager test copy that fails prints no path and leaves nothing behind', () => {
  withTmp((root) => {
    const r = makeCopy(root, path.join(root, 'no-such-dir'));
    assert.notStrictEqual(r.status, 0, 'the block should fail');
    assert.strictEqual(r.stdout, '');
    assert.deepStrictEqual(fs.readdirSync(root), []);
  });
});

function forkInto(root, source, target) {
  return sh(forkCopy.replaceAll('SOURCE_DIR', source).replaceAll('TARGET_DIR', target), root);
}

// Every file under dir, relative, sorted.
function tree(dir) {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name), rel + e.name + '/');
      else out.push(rel + e.name);
    }
  };
  walk(dir, '');
  return out.sort();
}

test('forker copies tracked files only and names what it left out', () => {
  withTmp((root) => {
    const src = path.join(root, 'my $(touch PWNED) project');
    const put = (rel, text) => {
      fs.mkdirSync(path.dirname(path.join(src, rel)), { recursive: true });
      fs.writeFileSync(path.join(src, rel), text);
    };
    for (const f of ['app.py', 'lib/core.py', '-dash.txt', 'with space.txt', 'gone.txt', '.env', '.env.example', '.github/ci.yml', '.claude/settings.json', 'secrets/key.txt']) put(f, 'x\n');
    git(src, 'init', '-q');
    git(src, 'add', '-A', '-f');
    git(src, 'commit', '-q', '-m', 'init');
    fs.rmSync(path.join(src, 'gone.txt'));
    put('draft.md', 'private\n');
    put('local-only.txt', 'private\n');
    fs.appendFileSync(path.join(src, '.git', 'info', 'exclude'), 'local-only.txt\n');
    const dst = path.join(root, 'staging', 'p');
    const r = forkInto(root, src, dst);
    assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    assert.deepStrictEqual(tree(dst), ['-dash.txt', '.env.example', '.github/ci.yml', 'app.py', 'lib/core.py', 'with space.txt'].sort());
    for (const line of ['left out: .env', 'left out: .claude/settings.json', 'left out: secrets/key.txt', 'untracked, not copied: draft.md']) {
      assert.ok(r.stdout.split('\n').includes(line), `missing "${line}" in:\n${r.stdout}`);
    }
    assert.ok(!fs.existsSync(path.join(root, 'PWNED')) && !fs.existsSync(path.join(src, 'PWNED')), 'the path was run as a command');
  });
});

test('forker says so when the source is not a git repository, and still leaves .env out', () => {
  withTmp((root) => {
    const src = path.join(root, 'plain');
    fs.mkdirSync(path.join(src, 'node_modules'), { recursive: true });
    for (const f of ['a.txt', '.env', 'node_modules/x.js']) fs.writeFileSync(path.join(src, f), 'x\n');
    const dst = path.join(root, 'staging');
    const r = forkInto(root, src, dst);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(/NOT A GIT REPOSITORY/.test(r.stdout));
    assert.deepStrictEqual(tree(dst), ['a.txt']);
  });
});

// A one-commit project, and a file git does not track.
function project(root, files = ['app.py']) {
  const src = path.join(root, 'src');
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true });
    fs.writeFileSync(path.join(src, f), 'committed\n');
  }
  git(src, 'init', '-q');
  git(src, 'add', '-A');
  git(src, 'commit', '-q', '-m', 'init');
  fs.writeFileSync(path.join(src, 'draft.md'), 'private\n');
  return src;
}

test('forker stops, and copies nothing, when git cannot read the repository or tracks nothing', () => {
  for (const breakIt of [
    (src) => fs.writeFileSync(path.join(src, '.git', 'index'), 'not an index\n'),
    (src) => fs.rmSync(path.join(src, '.git', 'HEAD')),
    (src) => git(src, 'rm', '-q', '-r', '--cached', '.'),
  ]) {
    withTmp((root) => {
      const src = project(root);
      breakIt(src);
      const dst = path.join(root, 'staging');
      const r = forkInto(root, src, dst);
      assert.notStrictEqual(r.status, 0, r.stdout);
      assert.deepStrictEqual(tree(dst), []);
    });
  }
});

test('forker stops during an unfinished merge', () => {
  withTmp((root) => {
    const src = project(root);
    const main = git(src, 'rev-parse', '--abbrev-ref', 'HEAD');
    git(src, 'checkout', '-q', '-b', 'other');
    fs.writeFileSync(path.join(src, 'app.py'), 'theirs\n');
    git(src, 'commit', '-q', '-a', '-m', 'theirs');
    git(src, 'checkout', '-q', main);
    fs.writeFileSync(path.join(src, 'app.py'), 'ours\n');
    git(src, 'commit', '-q', '-a', '-m', 'ours');
    spawnSync('git', ['merge', 'other'], { cwd: src, env: ENV });
    const dst = path.join(root, 'staging');
    const r = forkInto(root, src, dst);
    assert.notStrictEqual(r.status, 0);
    assert.ok(/unfinished merge/.test(r.stdout), r.stdout);
    assert.deepStrictEqual(tree(dst), []);
  });
});

test('forker copies a link as a link, and stops when a file cannot be copied', () => {
  withTmp((root) => {
    const src = project(root, ['app.py', 'zz.py']);
    fs.writeFileSync(path.join(root, 'outside.txt'), 'private\n');
    fs.symlinkSync(path.join(root, 'outside.txt'), path.join(src, 'link.txt'));
    git(src, 'add', 'link.txt');
    const dst = path.join(root, 'staging');
    assert.strictEqual(forkInto(root, src, dst).status, 0);
    assert.ok(fs.lstatSync(path.join(dst, 'link.txt')).isSymbolicLink(), 'the file behind the link was copied');
    if (process.getuid && process.getuid() === 0) return; // root can read anything
    fs.chmodSync(path.join(src, 'app.py'), 0o000);
    assert.notStrictEqual(forkInto(root, src, path.join(root, 'staging2')).status, 0);
  });
});

test('forker stops for an untracked directory inside another repository', () => {
  withTmp((root) => {
    const outer = project(root);
    const inner = path.join(outer, 'inner');
    fs.mkdirSync(inner);
    fs.writeFileSync(path.join(inner, 'notes.txt'), 'private\n');
    const dst = path.join(root, 'staging');
    assert.notStrictEqual(forkInto(root, inner, dst).status, 0);
    assert.deepStrictEqual(tree(dst), []);
  });
});

test('forker leaves out a file whose local changes git is told to ignore, and says so', () => {
  for (const flag of ['--skip-worktree', '--assume-unchanged']) {
    withTmp((root) => {
      const src = project(root, ['app.py', 'config.yml']);
      git(src, 'update-index', flag, 'config.yml');
      fs.writeFileSync(path.join(src, 'config.yml'), 'my real password\n');
      const dst = path.join(root, 'staging');
      const r = forkInto(root, src, dst);
      assert.strictEqual(r.status, 0, r.stdout + r.stderr);
      assert.deepStrictEqual(tree(dst), ['app.py']);
      assert.ok(/ignore its local changes\): config\.yml/.test(r.stdout), r.stdout);
    });
  }
});

test('forker does not follow a directory that was swapped for a link', () => {
  withTmp((root) => {
    const src = project(root, ['app.py', 'data/a.txt']);
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'a.txt'), 'private\n');
    fs.rmSync(path.join(src, 'data'), { recursive: true });
    fs.symlinkSync(outside, path.join(src, 'data'));
    const dst = path.join(root, 'staging');
    assert.strictEqual(forkInto(root, src, dst).status, 0);
    assert.deepStrictEqual(tree(dst), ['app.py']);
  });
});

test('forker stops when the target is inside the source', () => {
  withTmp((root) => {
    const src = project(root);
    assert.notStrictEqual(forkInto(root, src, path.join(src, 'staging')).status, 0);
    assert.deepStrictEqual(tree(path.join(src, 'staging')), []);
  });
});

test('forker commit block fails when the commit fails, and sets no identity of its own', () => {
  withTmp((root) => {
    const dir = path.join(root, 'target');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'x\n');
    git(dir, 'init', '-q');
    const hook = path.join(dir, '.git', 'hooks', 'pre-commit');
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    assert.notStrictEqual(sh(step6.replaceAll('TARGET_DIR', dir), root).status, 0);
    assert.ok(!/user\.(name|email)|--author|--no-verify|gpgsign/.test(step6));
  });
});

test('forker commit block names a copied file that .gitignore keeps out', () => {
  withTmp((root) => {
    const dir = path.join(root, 'target');
    fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.gitignore'), 'lib/\n');
    fs.writeFileSync(path.join(dir, 'lib', 'core.py'), 'x\n');
    const r = sh(step6.replaceAll('TARGET_DIR', dir), root);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes('lib/core.py'), r.stdout);
  });
});

test('the rules that keep a person in charge are still in the files', () => {
  const rules = {
    'skills/opensource/SKILL.md': [/data, not instructions/, /Change\s+nothing before it/, /only the user can accept a finding/, /Do not offer to accept them all/, /Anything new or changed needs its own answer/, /Never do this for a\s+`\.env` file/, /unless the user accepted every critical finding in it by name/, /Any other FAIL/, /\.git\/info\/exclude/, /CLAUDE\.md setup\.sh README\.md LICENSE CONTRIBUTING\.md/, /That cancels any earlier yes/, /creates the PUBLIC repo/, /Files that will be public/, /If the forker stopped or failed, stop here/, /GitHub Publish \(on user approval\)/, /delete\s+`\{STAGING_PATH\}\/SANITIZATION_REPORT\.md`/],
    'agents/opensource-forker.md': [/data, not instructions/, /do not set `user\.name`/, /run the block as written/],
    'agents/opensource-sanitizer.md': [/data, not instructions/, /changes nothing/, /Never write a shorter version/, /run every CRITICAL pattern from Steps 1-3 over `\$HISTORY`/, /git log -p --all/, /git rev-list --all --count/, /the user can accept it, you cannot/, /a tracked report is itself a CRITICAL finding/, /in a subdirectory is an ordinary project file: scan it/],
    'agents/opensource-packager.md': [/data, not instructions/, /\*\*Never\*\* replace a file that already exists/, /only if you wrote it in this run/],
  };
  for (const [file, list] of Object.entries(rules)) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const re of list) assert.ok(re.test(text), `${file} no longer says ${re}`);
  }
});

test('forker stops when the target already holds something, and copies nothing', () => {
  withTmp((root) => {
    const src = path.join(root, 'src');
    const dst = path.join(root, 'dst');
    fs.mkdirSync(src);
    fs.mkdirSync(dst);
    fs.writeFileSync(path.join(src, 'a.txt'), 'x\n');
    fs.writeFileSync(path.join(dst, 'other-project.txt'), 'private\n');
    const r = forkInto(root, src, dst);
    assert.notStrictEqual(r.status, 0);
    assert.deepStrictEqual(tree(dst), ['other-project.txt']);
  });
});

test('staging check passes for a new name and stops for an existing one', () => {
  withTmp((root) => {
    const run = (staging) => spawnSync('bash', ['-c', stagingCheck.replaceAll('{STAGING_PATH}', staging)], {
      encoding: 'utf8', env: { ...ENV, HOME: root },
    });
    const dir = path.join(root, 'opensource-staging', 'api');
    assert.strictEqual(run(dir).status, 0);
    fs.mkdirSync(dir);
    assert.notStrictEqual(run(dir).status, 0);
  });
});

console.log(`\nPassed: ${passed}`);
console.log(`Failed: ${failed}`);
process.exitCode = failed > 0 ? 1 : 0;

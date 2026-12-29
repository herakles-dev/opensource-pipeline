#!/usr/bin/env node
/**
 * Covers what this repo adds on top of the upstream publish-order fix:
 *   - the Step 5b check that the generated files are in the commit (a project .gitignore can
 *     leave them out without any message)
 *   - the forker commit block and the fold-in block stopping when `cd` fails, so they never
 *     run `git add -A` and commit in whatever repository the caller happens to be in
 *
 * Run with: node tests/skills/opensource-pipeline-additions.test.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const SKILL_MD = path.join(ROOT, 'skills', 'opensource', 'SKILL.md');
const FORKER_MD = path.join(ROOT, 'agents', 'opensource-forker.md');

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

console.log(`\nPassed: ${passed}`);
console.log(`Failed: ${failed}`);
process.exitCode = failed > 0 ? 1 : 0;

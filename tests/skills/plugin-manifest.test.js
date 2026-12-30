#!/usr/bin/env node
/**
 * Checks that the plugin manifest and what the docs say about a plugin install agree:
 * the manifest parses and names the plugin, an icon sits beside it, the README carries the
 * install line, and the skill names the agents the way a plugin install registers them.
 * Also checks that the README has its example prompts, Privacy and Support sections, and that
 * Privacy names the `gh api` and `gh repo` calls in SKILL.md.
 *
 * Run with: node tests/skills/plugin-manifest.test.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..', '..');
const ROOT = path.join(REPO, 'plugin');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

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

console.log('\n=== Testing the plugin manifest ===\n');

const manifest = JSON.parse(read('.claude-plugin/plugin.json'));

test('manifest has a name and a description, and no version', () => {
  assert.strictEqual(manifest.name, 'opensource-pipeline');
  // With a version declared, `claude plugin update` delivers nothing until the version is bumped.
  // Without one, updates follow the commit, so a fix reaches plugin users on their next update.
  assert.strictEqual(manifest.version, undefined, 'declaring a version stops fixes reaching users until it is bumped');
  assert.ok(manifest.description && manifest.description.length > 20);
});

test('the listing links are set, so the directory does not guess them from the README', () => {
  for (const key of ['documentationUrl', 'privacyPolicyUrl', 'supportUrl', 'termsOfServiceUrl']) {
    assert.ok(String(manifest[key]).startsWith(`${manifest.repository}/`), `${key} is missing or points somewhere else`);
  }
  assert.ok(manifest.privacyPolicyUrl.endsWith('/plugin/README.md#privacy'));
});

test('an icon sits beside the manifest', () => {
  const icon = path.join(ROOT, '.claude-plugin', 'icon.png');
  assert.ok(fs.existsSync(icon), 'no .claude-plugin/icon.png');
  assert.strictEqual(fs.readFileSync(icon).subarray(1, 4).toString('latin1'), 'PNG');
});

test('every agent file has the name a plugin install registers it under', () => {
  const skill = read('skills/opensource/SKILL.md');
  for (const file of fs.readdirSync(path.join(ROOT, 'agents')).filter((f) => f.endsWith('.md'))) {
    const name = read(path.join('agents', file)).match(/^name:\s*(\S+)\s*$/m);
    assert.ok(name, `agents/${file} has no name in its frontmatter`);
    assert.strictEqual(name[1], file.replace(/\.md$/, ''), `agents/${file}: name does not match the file name`);
    assert.ok(skill.includes(`${manifest.name}:${name[1]}`), `SKILL.md does not mention ${manifest.name}:${name[1]}`);
  }
});

test('README carries the marketplace install line and the plugin command name', () => {
  const readme = fs.readFileSync(path.join(REPO, 'README.md'), 'utf8');
  assert.ok(readme.includes(`/plugin install ${manifest.name} --marketplace herakles-dev/claude-plugins`));
  assert.ok(read('README.md').includes(`/${manifest.name}:opensource fork`));
});

test('README has the privacy, support and example sections the plugin directory asks for', () => {
  const readme = read('README.md');
  const section = (heading) => {
    const start = readme.indexOf(`\n${heading}\n`);
    assert.ok(start !== -1, `README has no "${heading}" section`);
    const body = readme.slice(start + heading.length + 2);
    const end = body.search(/\n##+ /);
    return end === -1 ? body : body.slice(0, end);
  };
  const examples = section('### Example prompts').match(/^- /gm) || [];
  assert.ok(examples.length >= 3, `only ${examples.length} example prompts`);
  const support = section('## Support');
  assert.ok(support.includes(`${manifest.repository}/issues`));
  assert.ok(support.includes('hello@herakles.dev'));
  // Each `gh api` and `gh repo` call in SKILL.md has to be named in the privacy section.
  const privacy = section('## Privacy');
  const calls = new Set(read('skills/opensource/SKILL.md').match(/\bgh (?:api|repo) \w+/g));
  assert.ok(calls.size > 0, 'found no gh calls in SKILL.md');
  for (const call of calls) assert.ok(privacy.includes(call), `Privacy does not mention "${call}"`);
});

test('the plugin folder holds only files a plugin directory accepts from an individual', () => {
  const files = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      assert.ok(!e.isSymbolicLink(), `${rel}${e.name} is a link`);
      if (e.isDirectory()) walk(path.join(dir, e.name), `${rel}${e.name}/`);
      else files.push(rel + e.name);
    }
  };
  walk(ROOT, '');
  assert.deepStrictEqual(files.sort(), [
    '.claude-plugin/icon.png', '.claude-plugin/plugin.json', 'LICENSE', 'README.md',
    'agents/opensource-forker.md', 'agents/opensource-packager.md', 'agents/opensource-sanitizer.md',
    'skills/opensource/SKILL.md',
  ]);
  for (const f of files.filter((n) => !n.endsWith('.png'))) assert.ok(!read(f).startsWith('#!'), `${f} starts with #!`);
  assert.strictEqual(read('LICENSE'), fs.readFileSync(path.join(REPO, 'LICENSE'), 'utf8'), 'the two LICENSE files differ');
});

console.log(`\nPassed: ${passed}`);
console.log(`Failed: ${failed}`);
process.exitCode = failed > 0 ? 1 : 0;

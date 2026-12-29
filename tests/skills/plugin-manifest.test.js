#!/usr/bin/env node
/**
 * Checks that the plugin manifest and what the docs say about a plugin install agree:
 * the manifest parses and names the plugin, an icon sits beside it, the README carries the
 * install line, and the skill names the agents the way a plugin install registers them.
 *
 * Run with: node tests/skills/plugin-manifest.test.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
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
  const readme = read('README.md');
  assert.ok(readme.includes(`/plugin install ${manifest.name} --marketplace herakles-dev/claude-plugins`));
  assert.ok(readme.includes(`/${manifest.name}:opensource fork`));
});

console.log(`\nPassed: ${passed}`);
console.log(`Failed: ${failed}`);
process.exitCode = failed > 0 ? 1 : 0;

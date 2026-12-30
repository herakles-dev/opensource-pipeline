#!/usr/bin/env node
/**
 * Runs the secret patterns in agents/opensource-sanitizer.md against made-up secrets in the places
 * projects keep them, and against ordinary code that must not fail the scan. Also checks that the
 * forker looks for the same list.
 *
 * The samples are put together at run time, so this file holds nothing a secret scanner would match.
 *
 * Run with: node tests/skills/opensource-pipeline-patterns.test.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', 'plugin');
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

console.log('\n=== Testing the secret patterns ===\n');

const sanitizer = read('agents/opensource-sanitizer.md');
const section = (text, from, to) => text.split(from)[1].split(to)[0];
const patternsIn = (text) => [...text.matchAll(/^pattern: (.*)$/gm)].map((m) => m[1]);
const compile = (p) => (p.startsWith('(?i)') ? new RegExp(p.slice(4), 'i') : new RegExp(p));

const secretList = patternsIn(section(sanitizer, '### Step 1: Secrets Scan', '#### Heuristic Patterns'));
const secrets = secretList.map(compile);
const warnings = patternsIn(section(sanitizer, '#### Heuristic Patterns', '### Step 2')).map(compile);
const pii = patternsIn(section(sanitizer, '### Step 2: PII Scan', '### Step 3')).map(compile);
const WARN_ROUTES = '# The same without a slash after the name';
const internalText = section(sanitizer, '### Step 3: Internal References Scan', '### Step 4');
const internal = patternsIn(internalText.replace(internalText.split(WARN_ROUTES)[1].split('severity: WARNING')[0], '')).map(compile);
const routes = patternsIn(internalText.split(WARN_ROUTES)[1].split('severity: WARNING')[0]).map(compile);
const hit = (list, line) => list.some((re) => re.test(line));

const a = (n) => 'aB3dE6gH9jK2mN5pQ8sT1vW4xY7z'.repeat(8).slice(0, n);
const hex = (n) => '0a1b2c3d4e5f6789'.repeat(8).slice(0, n);
const num = (n) => '1234567890'.repeat(3).slice(0, n);
const up = (n) => 'A1B2C3D4E5F6G7H8J9K0'.slice(0, n);

const MUST_FAIL = {
  'OpenAI key in a shell export': `export OPENAI_API_KEY=${'sk-' + 'proj-'}${a(48)}`,
  'OpenAI key under a plain name': `key = ${'sk-' + 'proj-'}${a(48)}`,
  'Anthropic key in Python': `ANTHROPIC_API_KEY = "${'sk-' + 'ant-api03-'}${a(90)}"`,
  'Anthropic key in a JS constructor': `new Anthropic({ apiKey: "${'sk-' + 'ant-api03-'}${a(90)}" })`,
  'Stripe live key': `require('stripe')('${'sk_' + 'live_'}${a(40)}')`,
  'Stripe webhook secret': `webhook_secret: ${'whsec' + '_'}${a(32)}`,
  'AWS key id': `access_key = "${'AK' + 'IA'}${up(16)}"`,
  'AWS temporary key id': `{"AccessKeyId": "${'AS' + 'IA'}${up(16)}"}`,
  'AWS secret in Terraform': `  secret_key = "${a(40)}"`,
  'Slack bot token': `WebClient("${'xox' + 'b-'}${num(12)}-${num(13)}-${a(24)}")`,
  'npm token': `//registry.npmjs.org/:_authToken=${'npm' + '_'}${a(36)}`,
  'PyPI token': `password = ${'pypi-' + 'AgEIcHlwaS5vcmc'}${a(100)}`,
  'Telegram bot token': `Bot("${num(10)}:${'A' + 'A'}${a(33)}")`,
  'Discord webhook': `curl https://${'discord.com/api/' + 'webhooks/'}${num(19)}/${a(68)}`,
  'Azure storage string': `AccountName=acme;${'Account' + 'Key='}${a(86)}==;`,
  'Hugging Face token': `login("${'hf' + '_'}${'abCdEfGhIjKlMnOpQrStUvWxYzabCdEfGh'}")`,
  'DigitalOcean token': `x = "${'dop' + '_v1_'}${hex(64)}"`,
  'GitHub token': `GH: ${'gh' + 'p_'}${a(36)}`,
  'GitLab token': `glab auth login --token ${'glp' + 'at-'}${a(20)}`,
  'Google API key': `apiKey: "${'AI' + 'za'}${a(35)}"`,
  'postgresql URL': `DB = "postgresql://admin:${a(16)}@db.example.net:5432/app"`,
  'postgresql URL with a driver': `postgresql+asyncpg://admin:${a(16)}@db/app`,
  'mongodb+srv URL': `mongodb+srv://admin:${a(16)}@cluster0.example.net/x`,
  'redis URL with only a password': `rediss://:${a(24)}@cache.example.net:6380`,
  'git remote with a password': `git clone https://deploy:${a(20)}@git.example.net/x.git`,
  'JSON password': `  "password": "${a(18)}"`,
  'JSON api_key': `  "api_key": "${a(32)}"`,
  'camelCase password': `dbPassword: '${a(12)}',`,
  'DB_PASSWORD in an env file': `DB_PASSWORD=${a(12)}`,
  'DB_PASS in an env file': `DB_PASS=${a(12)}`,
  'Go assignment': `password := "${a(12)}"`,
  'PHP array': `'password' => '${a(12)}',`,
  'typed Python': `password: str = "${a(12)}"`,
  'subscript': `config["password"] = "${a(12)}"`,
  'suffixed name': `DB_PASSWORD_PROD=${a(12)}`,
  'SECRET_KEY_BASE': `SECRET_KEY_BASE="${a(40)}"`,
  'password with a dollar sign': 'password = "Xy$7kQ9zLm2"',
  'unquoted password before a comment': `password: ${a(12)}  # prod`,
  'unquoted password before another command': `export DB_PASSWORD=${a(12)} && ./run.sh`,
  'env value with a dot': `DB_PASSWORD=Fk9a.Qz81xx`,
  'env signing key with a dot': `SIGNING_KEY=Fk9a.Qz81xxLmNo`,
  'password starting with an at sign': 'password = "@dmin2024"',
  'netrc': `machine api.example.net login bob password ${a(20)}`,
  'older OpenAI key': `x = "${'s' + 'k-'}${a(48)}"`,
  'Django SECRET_KEY': `SECRET_KEY = 'django-insecure-${a(40)}'`,
  'ODBC password': `Server=db;Password=Tr0ub4dor&3x;`,
  'PKCS8 private key': '-----BEGIN ' + 'PRIVATE KEY-----',
  'encrypted private key': '-----BEGIN ENCRYPTED ' + 'PRIVATE KEY-----',
  'Bearer header': `-H "Authorization: Bearer ${a(40)}"`,
};
for (const [name, line] of Object.entries(MUST_FAIL)) {
  test(`fails on: ${name}`, () => assert.ok(hit(secrets, line), 'no critical pattern matches it'));
}

const MUST_PASS = [
  'const apiKey = process.env.API_KEY;',
  'api_key = os.environ["API_KEY"]',
  'password: ${DB_PASSWORD}',
  'DATABASE_URL: postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/app',
  'postgresql://user:<password>@localhost:5432/mydb',
  'max_tokens: 1048576',
  'token_count = 1234567890',
  'def get_token(self, user_id2):',
  'secret_name: app-tls-2',
  'token: str = Field(...)',
  'SECRET_KEY=change-me-to-a-random-string',
  'http://localhost:3000/@scope/pkg',
  'bypass = "x1"',
  '"jsonwebtoken": "^9.0.2",',
  '"@octokit/auth-token": "10.0.0",',
  'secret: process.env.JWT_SECRET_V2,',
  'secretKey: process.env.S3_SECRET,',
  'password = hashlib.sha256',
  'password=args.db2_password',
  'password = sys.argv[1]',
  'token = get_token_v2()',
  'password = getpass.getpass()',
];
test('ordinary code and placeholders do not fail the scan', () => {
  assert.deepStrictEqual(MUST_PASS.filter((l) => hit(secrets, l)), []);
});

test('a password the critical patterns do not match is a warning', () => {
  for (const line of ['password = "correct-horse-battery"', 'password_prod_eu: Xk9.qLm2pW7v', 'password = "$uper5ecretPw"', 'pin_token = "12345678"']) {
    assert.ok(!hit(secrets, line) && hit(warnings, line), line);
  }
});

test('personal email is found whatever its case, and private addresses are', () => {
  assert.ok(hit(pii, 'mail Jane.Doe@' + 'Gmail.com'));
  assert.ok(hit(pii, 'host: 10.4.2.19'));
  assert.ok(!hit(pii, 'you@your-domain.com'));
});

test('home paths are found in URLs, flags and escaped JSON, and web addresses are not', () => {
  for (const l of ['cd /home/jsmith/x', 'file:///home/jsmith/x', '-I/home/jsmith/include', 'X=/Users/john.smith/dev', '{"p":"C:\\\\Users\\\\jsmith\\\\proj"}', 'C:\\Users\\jsmith\\x']) assert.ok(hit(internal, l), l);
  for (const l of ['https://example.com/home/about/', "app.get('/home/settings', f)", "router.get('/Users/search', f)"]) assert.ok(!hit(internal, l), l);
  assert.ok(hit(routes, 'cd /home/jsmith'), 'a home path without a slash after it is a warning');
});

test('the forker looks for every secret pattern the sanitizer fails on', () => {
  const forker = section(read('agents/opensource-forker.md'), '### Step 3: Secret Detection', '**Files to always remove:**').split('\n');
  assert.deepStrictEqual(secretList.filter((p) => !forker.includes(p)), []);
});

console.log(`\nPassed: ${passed}`);
console.log(`Failed: ${failed}`);
process.exitCode = failed > 0 ? 1 : 0;

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const prefix = 'return-traversal-errors-from-json-search: ';
const repo = path.resolve(__dirname, '..', '..');
const target = path.resolve(repo, process.env.CARGO_TARGET_DIR || 'target');
const binary = path.join(target, 'debug', 'kogen-context');

function run(command, args, extra = {}) {
  const result = spawnSync(command, args, {
    cwd: repo, encoding: 'utf8', timeout: 110000, maxBuffer: 8 * 1024 * 1024, ...extra,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, `${command} ${args.join(' ')} terminated by ${result.signal}`);
  return result;
}

function expectRefusal(result, code, status) {
  const detail = `stdout=${JSON.stringify(result.stdout)}, stderr=${JSON.stringify(result.stderr)}`;
  assert.equal(result.status, status, detail);
  assert.equal(result.stderr, '', detail);
  assert.match(result.stdout, /^[^\r\n]+\n$/, 'expected exactly one JSON packet followed by a newline');
  const packet = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(packet).sort(), ['error', 'version'], 'a refusal must not include partial search results');
  assert.equal(packet.version, 1);
  assert.ok(packet.error && typeof packet.error === 'object');
  assert.deepEqual(Object.keys(packet.error).sort(), ['code', 'message']);
  assert.equal(packet.error.code, code);
  assert.equal(typeof packet.error.message, 'string');
  assert.ok(packet.error.message.length > 0, 'a typed refusal needs a message');
}

// Exercise the final observer independently of a missing-feature failure.
if (require.main === module) {
  const valid = {
    status: 1, stderr: '',
    stdout: JSON.stringify({ version: 1, error: { code: 'io_error', message: 'cannot enumerate directory: app/locked: Permission denied' } }) + '\n',
  };
  const packet = (value) => ({ ...valid, stdout: JSON.stringify(value) + '\n' });
  if (process.argv[2] === 'good') {
    expectRefusal(valid, 'io_error', 1);
    console.log('JSON refusal observer accepted valid packet');
  } else if (process.argv[2] === 'bad') {
    const partial = { version: 1, operation: 'search', query: 'parse_config', matches: [{ path: 'app.py', line: 1, column: 5, text: 'x = parse_config()' }], truncated: false, limits: { max_matches: 100, max_line_chars: 500 } };
    for (const invalid of [
      { ...valid, status: 0 },
      { ...valid, stderr: valid.stdout },
      { ...valid, stdout: valid.stdout + valid.stdout },
      packet(partial),
      packet({ version: 1, error: { code: 'io_error', message: 'denied' }, matches: partial.matches }),
      packet({ version: 2, error: { code: 'io_error', message: 'denied' } }),
      packet({ version: 1, error: { code: 'not_found', message: 'denied' } }),
      packet({ version: 1, error: { code: 'io_error', message: '' } }),
    ]) {
      assert.throws(() => expectRefusal(invalid, 'io_error', 1), { name: 'AssertionError' });
    }
    console.log('JSON refusal observer rejected invalid packets');
    process.exitCode = 1;
  } else {
    throw new Error('expected observer control good or bad');
  }
} else {
  const { Given, When, Then, After } = require('@cucumber/cucumber');
  let built = false;

  Given(prefix + 'the CLI is built', { timeout: 115000 }, function () {
    if (!built) {
      const result = run('cargo', ['build', '--locked', '--offline']);
      assert.equal(result.status, 0, `cargo build --locked --offline failed:\n${result.stdout}${result.stderr}`);
      built = true;
    }
  });

  Given(prefix + 'a checkout contains these files', function (table) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kogen-json-search-')));
    this.jsonTraversal = { root, denied: [] };
    for (const row of table.hashes()) {
      const file = path.join(root, row.path);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, row.text + '\n');
    }
  });

  Given(prefix + 'directory {string} cannot be enumerated', function (relative) {
    const directory = path.join(this.jsonTraversal.root, relative);
    assert.ok(fs.statSync(directory).isDirectory());
    this.jsonTraversal.denied.push([directory, fs.statSync(directory).mode & 0o777]);
    fs.chmodSync(directory, 0o000);
    assert.doesNotThrow(() => fs.readdirSync(path.dirname(directory)));
    assert.throws(() => fs.readdirSync(directory), { code: 'EACCES' }, 'the fixture must cause real enumeration denial; run without permission bypass');
  });

  When(prefix + 'a JSON search for {string} runs in {string} order', function (literal, order) {
    this.jsonTraversalResult = run(binary, ['request'], {
      input: JSON.stringify({ version: 1, root: this.jsonTraversal.root, operation: 'search', literal, order }) + '\n',
    });
  });

  Then(prefix + 'the response is an {string} refusal with exit status {int} and no partial matches', function (code, status) {
    expectRefusal(this.jsonTraversalResult, code, status);
  });

  When(prefix + 'the configured check runs {string}', { timeout: 115000 }, function (command) {
    const words = command.split(' ');
    this.jsonTraversalCheck = { command, result: run(words[0], words.slice(1)) };
  });

  Then(prefix + 'the configured check passes', function () {
    const { command, result } = this.jsonTraversalCheck;
    assert.equal(result.status, 0, `${command} failed:\n${result.stdout}${result.stderr}`);
  });

  After(function () {
    if (!this.jsonTraversal) return;
    try {
      for (const [directory, mode] of this.jsonTraversal.denied) fs.chmodSync(directory, mode);
    } finally {
      fs.rmSync(this.jsonTraversal.root, { recursive: true, force: true });
    }
  });
}

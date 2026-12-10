'use strict';

// Steps of the Intent kogen-context-check-all-failures. They run `make check`
// from a scratch copy of the Makefile and scripts directory, with the command
// lines replaced by helper commands on PATH, so the real cargo checks are never run.

const { After, Given, Then, When } = require('@cucumber/cucumber');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const P = 'kogen-context-check-all-failures: ';
const repoRoot = path.resolve(__dirname, '..', '..');

function lines(text) {
  return text.split('\n').filter((l) => l !== '');
}

function newScratch(world) {
  world.scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kogen-check-all-')));
  const makefile = path.join(repoRoot, 'Makefile');
  assert.ok(fs.existsSync(makefile), `${makefile} does not exist`);
  fs.copyFileSync(makefile, path.join(world.scratch, 'Makefile'));
  const scripts = path.join(repoRoot, 'scripts');
  assert.ok(fs.existsSync(scripts), `${scripts} does not exist`);
  fs.cpSync(scripts, path.join(world.scratch, 'scripts'), { recursive: true });
  world.bin = path.join(world.scratch, 'bin');
  world.ranLog = path.join(world.scratch, 'ran.log');
  fs.mkdirSync(world.bin);
  const exe = (name, body) => fs.writeFileSync(path.join(world.bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  exe('cargo', 'exit 0');
  exe('ok-first', 'echo ok-first >> "$RAN_LOG"');
  exe('ok-last', 'echo ok-last >> "$RAN_LOG"');
  exe('fail-a', 'echo boom-a; echo err-a >&2; exit 3');
  exe('fail-b', 'echo boom-b; exit 4');
}

function finish(world, r, what) {
  assert.equal(r.error, undefined, `${what} could not run in ${world.scratch}: ${r.error}`);
  world.result = { what, status: r.status, signal: r.signal, output: r.stdout };
  world.all = r.stdout.split('\n');
  const at = world.all.map((l, i) => (l === 'check summary:' ? i : -1)).filter((i) => i >= 0);
  world.summaryAt = at.length === 1 ? at[0] : -1;
  world.summaryCount = at.length;
}

function describe(world) {
  return `${world.result.what} in ${world.scratch} (status ${world.result.status}, signal ${world.result.signal}), merged output ${JSON.stringify(world.result.output)}`;
}

After(function () {
  if (this.scratch) fs.rmSync(this.scratch, { recursive: true, force: true });
});

Given(P + 'a scratch directory with a copy of the repository Makefile and scripts directory and the helper commands cargo, ok-first, ok-last, fail-a and fail-b on PATH', function () {
  newScratch(this);
});

When(P + 'each command line in the first column below is replaced by the text beside it in the copy of the Makefile', function (table) {
  const file = path.join(this.scratch, 'Makefile');
  let text = fs.readFileSync(file, 'utf8');
  for (const [from, to] of table.raw()) {
    assert.ok(text.includes(from), `the Makefile copy does not contain ${JSON.stringify(from)}: ${JSON.stringify(text)}`);
    text = text.split(from).join(to);
  }
  fs.writeFileSync(file, text);
});

When(P + 'make check is run there with its standard output and standard error merged', function () {
  const env = { ...process.env, LC_ALL: 'C' };
  delete env.MAKEFLAGS;
  delete env.MAKELEVEL;
  delete env.MFLAGS;
  env.PATH = `${this.bin}${path.delimiter}${env.PATH}`;
  env.RAN_LOG = this.ranLog;
  const r = spawnSync('sh', ['-c', 'make check 2>&1'], { cwd: this.scratch, env, encoding: 'utf8', timeout: 60000 });
  finish(this, r, 'make check');
});

Then(P + 'the command exits with status zero', function () {
  assert.equal(this.result.status, 0, describe(this));
});

Then(P + 'the command exits with a non-zero status', function () {
  assert.ok(this.result.status !== 0 && this.result.status !== null, describe(this));
});

Then(P + 'the output has the line {string} exactly once and the lines after it start with the following lines', function (header, doc) {
  assert.equal(header, 'check summary:');
  assert.equal(this.summaryCount, 1, `expected one "check summary:" line; ${describe(this)}`);
  const expected = lines(doc);
  const actual = this.all.slice(this.summaryAt + 1, this.summaryAt + 1 + expected.length);
  assert.deepEqual(actual, expected, `summary block; ${describe(this)}`);
});

function section(world, header, marker) {
  assert.ok(world.summaryAt >= 0, `no single summary block; ${describe(world)}`);
  const above = world.all.slice(0, world.summaryAt);
  const at = above.indexOf(header);
  assert.ok(at >= 0, `the line ${JSON.stringify(header)} is not above the summary; ${describe(world)}`);
  let end = above.length;
  for (let i = at + 1; i < above.length; i++) {
    if (above[i].startsWith(marker)) {
      end = i;
      break;
    }
  }
  return above.slice(at + 1, end);
}

Then(P + 'above the summary the line {string} is followed by the output line {string} and the output line {string} before any other line starting with {string}', function (header, out, err, marker) {
  const lns = section(this, header, marker);
  assert.ok(lns.includes(out), `${JSON.stringify(out)} is not under ${JSON.stringify(header)}; section ${JSON.stringify(lns)}; ${describe(this)}`);
  assert.ok(lns.includes(err), `${JSON.stringify(err)} is not under ${JSON.stringify(header)}; section ${JSON.stringify(lns)}; ${describe(this)}`);
});

Then(P + 'above the summary the line {string} is followed by no output line {string}', function (header, out) {
  const lns = section(this, header, '== FAIL ');
  assert.ok(!lns.includes(out), `${JSON.stringify(out)} is under ${JSON.stringify(header)}; ${describe(this)}`);
});

Then(P + 'the output has no line {string}', function (line) {
  assert.ok(!this.all.includes(line), `unexpected line ${JSON.stringify(line)}; ${describe(this)}`);
});

Then(P + 'the file {string} in the scratch directory has exactly the following lines', function (name, doc) {
  const file = path.join(this.scratch, name);
  const got = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  assert.deepEqual(lines(got), lines(doc), `${file}; ${describe(this)}`);
});

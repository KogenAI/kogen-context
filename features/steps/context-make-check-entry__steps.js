'use strict';

// Steps of the Intent context-make-check-entry. They run make on the
// repository Makefile, with a recording fake cargo for the stop-at-failure case.

const { After, Given, Then, When } = require('@cucumber/cucumber');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const P = 'context-make-check-entry: ';
const repoRoot = path.resolve(__dirname, '..', '..');

function lines(text) {
  return text.split('\n').filter((l) => l !== '');
}

function makeEnv(extraPath) {
  const env = { ...process.env };
  delete env.MAKEFLAGS;
  delete env.MAKELEVEL;
  delete env.MFLAGS;
  env.LC_ALL = 'C';
  if (extraPath) env.PATH = `${extraPath}${path.delimiter}${env.PATH}`;
  return env;
}

function runMake(cwd, args, env) {
  const r = spawnSync('make', args, { cwd, env, encoding: 'utf8', timeout: 60000 });
  assert.equal(r.error, undefined, `make ${args.join(' ')} could not run in ${cwd}: ${r.error}`);
  return {
    cmd: `make ${args.join(' ')} in ${cwd}`,
    status: r.status,
    signal: r.signal,
    stdout: r.stdout,
    stderr: r.stderr,
  };
}

function describe(r) {
  return `${r.cmd} (status ${r.status}, signal ${r.signal}), stdout ${JSON.stringify(r.stdout)}, stderr ${JSON.stringify(r.stderr)}`;
}

function git(args) {
  const r = spawnSync('git', args, { cwd: repoRoot });
  assert.equal(r.error, undefined, `git ${args.join(' ')} could not run: ${r.error}`);
  assert.equal(r.status, 0, `git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout;
}

After(function () {
  if (this.scratch) fs.rmSync(this.scratch, { recursive: true, force: true });
});

When(P + 'make prints the recipe of the target {string} without running it in the repository root', function (target) {
  this.result = runMake(repoRoot, ['-n', target], makeEnv());
});

Then(P + 'the printed commands are exactly the following lines in order', function (doc) {
  assert.equal(this.result.status, 0, describe(this.result));
  assert.deepEqual(lines(this.result.stdout), lines(doc), describe(this.result));
});

Given(P + 'a scratch directory whose cargo records its arguments and exits with status {int} when its first argument is {string}', function (status, first) {
  this.scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kogen-make-check-')));
  this.bin = path.join(this.scratch, 'bin');
  this.log = path.join(this.scratch, 'cargo.log');
  fs.mkdirSync(this.bin);
  const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  const script = [
    '#!/bin/sh',
    `echo "$*" >> ${quote(this.log)}`,
    `if [ "$1" = ${quote(first)} ]; then exit ${status}; fi`,
    'exit 0',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(this.bin, 'cargo'), script, { mode: 0o755 });
});

When(P + 'the repository Makefile is copied there and {string} is run in that directory', function (command) {
  const source = path.join(repoRoot, 'Makefile');
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(this.scratch, 'Makefile'));
  const words = command.split(' ');
  assert.equal(words[0], 'make', `only make is run, got ${command}`);
  this.result = runMake(this.scratch, words.slice(1), makeEnv(this.bin));
});

Then(P + 'the cargo calls recorded are exactly the following lines', function (doc) {
  const recorded = fs.existsSync(this.log) ? fs.readFileSync(this.log, 'utf8') : '';
  assert.deepEqual(lines(recorded), lines(doc), `cargo calls recorded in ${this.log}; ${describe(this.result)}`);
});

Then(P + 'make exits with a non-zero status', function () {
  assert.notEqual(this.result.status, 0, describe(this.result));
});

Then(P + 'make reports the exit status {int} of the failing command', function (status) {
  assert.match(this.result.stderr, new RegExp(`\\*\\*\\* \\[[^\\n]*\\] Error ${status}\\b`), describe(this.result));
});

When(P + 'README.md is read', function () {
  this.readme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
});

Then(P + 'README.md tells the reader to run {string} before finishing a change', function (command) {
  const all = this.readme.split('\n');
  const window = (i) => all.slice(Math.max(0, i - 3), i + 2).join('\n');
  const hits = all.map((l, i) => (l.includes(command) ? i : -1)).filter((i) => i >= 0);
  assert.ok(hits.length > 0, `README.md does not mention ${command}`);
  const ok = hits.some((i) => /before/i.test(window(i)) && /finish/i.test(window(i)) && /change/i.test(window(i)));
  assert.ok(ok, `README.md mentions ${command} but no mention has "before", "finish" and "change" within three lines before it and one after it; mentions: ${JSON.stringify(hits.map(window))}`);
});

When(P + 'the repository is compared with its HEAD commit', function () {
  this.head = 'HEAD';
});

Then(P + 'the file {string} is byte-for-byte the file at HEAD', function (file) {
  const atHead = git(['show', `${this.head}:${file}`]);
  const onDisk = fs.readFileSync(path.join(repoRoot, file));
  assert.ok(atHead.equals(onDisk), `${file} differs from the file at HEAD`);
});

Then(P + 'no file of src, tests, Cargo.toml or Cargo.lock differs from HEAD', function () {
  const out = git(['status', '--porcelain', '--', 'src', 'tests', 'Cargo.toml', 'Cargo.lock']).toString('utf8');
  assert.equal(out, '', `changed paths: ${out}`);
});

Then(P + 'the repository root has a Makefile', function () {
  assert.ok(fs.existsSync(path.join(repoRoot, 'Makefile')), `${repoRoot}/Makefile does not exist`);
});

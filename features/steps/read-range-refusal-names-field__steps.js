'use strict';

// Steps of the Intent read-range-refusal-names-field. They run the
// kogen-context binary that Cargo builds as `read` on the example checkout and
// judge its exit status, standard output and standard error.

const { Given, When, Then } = require('@cucumber/cucumber');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const prefix = 'read-range-refusal-names-field: ';
const repo = path.resolve(__dirname, '../..');
const target = process.env.CARGO_TARGET_DIR
  ? path.resolve(repo, process.env.CARGO_TARGET_DIR)
  : path.join(repo, 'target');
const binary = path.join(target, 'debug', 'kogen-context');
const root = path.join(repo, 'contract', 'examples', 'checkout');
let built = false;

Given(prefix + 'the CLI is built and the example checkout exists', { timeout: 115000 }, function () {
  if (!built) {
    const result = spawnSync('cargo', ['build', '--locked', '--offline', '--bin', 'kogen-context'], {
      cwd: repo, encoding: 'utf8', timeout: 110000,
    });
    assert.equal(result.status, 0,
      `cargo build --locked --offline --bin kogen-context: ${result.error || ''}\n${result.stdout}${result.stderr}`);
    built = true;
  }
  assert.ok(fs.statSync(path.join(root, 'util.py')).isFile());
});

When(prefix + 'kogen-context read is run on the example checkout for util.py with start {string} and end {string}', function (start, end) {
  this.readArguments = ['read', root, 'util.py', start, end];
  this.readResult = spawnSync(binary, this.readArguments, { cwd: repo, encoding: 'utf8', timeout: 10000 });
  assert.equal(this.readResult.error, undefined, `${binary} ${this.readArguments.join(' ')}: ${this.readResult.error}`);
});

function context(world) {
  const r = world.readResult;
  return `kogen-context ${world.readArguments.slice(2).join(' ')}: status=${r.status}, stdout=${JSON.stringify(r.stdout)}, stderr=${JSON.stringify(r.stderr)}`;
}

function refusal(world) {
  const r = world.readResult;
  let body;
  try {
    body = JSON.parse(r.stderr);
  } catch (error) {
    assert.fail(`standard error is not one JSON refusal: ${context(world)}`);
  }
  assert.equal(typeof body.error, 'object', context(world));
  return body.error;
}

Then(prefix + 'the exit status is exactly {int}', function (status) {
  assert.equal(this.readResult.status, status, context(this));
});

Then(prefix + 'standard output is empty', function () {
  assert.equal(this.readResult.stdout, '', context(this));
});

Then(prefix + 'standard error is empty', function () {
  assert.equal(this.readResult.stderr, '', context(this));
});

Then(prefix + 'the refusal code is {string}', function (code) {
  assert.equal(refusal(this).code, code, context(this));
});

Then(prefix + 'the refusal message names {string} and not {string}', function (named, other) {
  const message = refusal(this).message;
  assert.equal(typeof message, 'string', context(this));
  assert.match(message, new RegExp(`\\b${named}\\b`, 'i'), `message must name ${named}: ${context(this)}`);
  assert.doesNotMatch(message, new RegExp(`\\b${other}\\b`, 'i'), `message must not name ${other}: ${context(this)}`);
});

Then(prefix + 'the refusal message is exactly {string}', function (message) {
  assert.equal(refusal(this).message, message, context(this));
});

Then(prefix + 'the packet is', function (expected) {
  assert.deepEqual(JSON.parse(this.readResult.stdout), JSON.parse(expected), context(this));
});

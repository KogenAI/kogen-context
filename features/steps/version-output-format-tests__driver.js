'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const slug = 'version-output-format-tests';
const tag = 'v9.8.7-synthetic';
const commit = '0123abcdsynthetic';

// The documented lines come from README.md; TAG and COMMIT stand for the release metadata.
function documented() {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const release = readme.match(/`(kogen-context [0-9][^ `]* \(tag TAG, commit COMMIT\))` for a release build/);
  const development = readme.match(/`(kogen-context [0-9][^ `]* \(development build\))` otherwise/);
  assert.ok(release && development, 'README.md no longer documents both version lines');
  const manifest = fs.readFileSync(path.join(root, 'Cargo.toml'), 'utf8').match(/^version = "([^"]+)"$/m);
  assert.ok(manifest, 'Cargo.toml has no package version');
  for (const line of [release[1], development[1]]) {
    assert.ok(line.startsWith(`kogen-context ${manifest[1]} (`), `README line ${line} does not use package version ${manifest[1]}`);
  }
  return {
    release: release[1].replace('TAG', tag).replace('COMMIT', commit) + '\n',
    development: development[1] + '\n',
  };
}

// Each mutation breaks one property of `version_line` in a disposable copy of
// src/main.rs and names the build whose `version` output must change.
const mainFile = 'src/main.rs';
const commitEnv = 'option_env!("KOGEN_CONTEXT_RELEASE_COMMIT")';
const tagEnv = 'option_env!("KOGEN_CONTEXT_RELEASE_TAG")';
const mutations = {
  'development line': { from: '(development build)', to: '(dev build)', env: {}, expect: 'development' },
  'release line': { from: '(tag {tag}, commit {commit})', to: '(tag {tag} commit {commit})', env: { tag, commit }, expect: 'release' },
  'missing-commit fallback': { from: commitEnv, to: `Some(${commitEnv}.unwrap_or("unknown"))`, env: { tag }, expect: 'development' },
  'missing-tag fallback': { from: tagEnv, to: `Some(${tagEnv}.unwrap_or("unknown"))`, env: { commit }, expect: 'development' },
};

function copy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'version-output-'));
  for (const f of ['Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'src']) {
    fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
  }
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.copyFileSync(path.join(root, 'tests/cli.rs'), path.join(dir, 'tests/cli.rs'));
  return dir;
}

function cargo(dir, args, extraEnv, target) {
  const env = { ...process.env, CARGO_TARGET_DIR: target };
  delete env.KOGEN_CONTEXT_RELEASE_TAG;
  delete env.KOGEN_CONTEXT_RELEASE_COMMIT;
  Object.assign(env, extraEnv);
  const r = spawnSync('cargo', args, { cwd: dir, encoding: 'utf8', timeout: 100000, env });
  const detail = `cargo ${args.join(' ')}, status=${r.status}, signal=${r.signal}, error=${r.error}\n${r.stdout || ''}${r.stderr || ''}`;
  assert.equal(r.error, undefined, detail);
  assert.equal(r.signal, null, detail);
  return { r, detail };
}

// Builds the copy with the given metadata and returns what its `version` command prints.
function versionOutput(dir, env) {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'version-target-'));
  try {
    const metadata = {};
    if (env.tag !== undefined) metadata.KOGEN_CONTEXT_RELEASE_TAG = env.tag;
    if (env.commit !== undefined) metadata.KOGEN_CONTEXT_RELEASE_COMMIT = env.commit;
    const build = cargo(dir, ['build', '--locked', '--offline', '--bin', 'kogen-context'], metadata, target);
    assert.equal(build.r.status, 0, `fixture build failed: ${build.detail}`);
    const binary = path.join(target, 'debug', 'kogen-context');
    assert.ok(fs.existsSync(binary), `no binary was built at ${binary}`);
    const run = spawnSync(binary, ['version'], { encoding: 'utf8', timeout: 20000 });
    assert.equal(run.error, undefined, `running ${binary} version failed: ${run.error}`);
    assert.equal(run.status, 0, `${binary} version exited ${run.status}, signal ${run.signal}`);
    return run.stdout;
  } finally {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

function cliTests(dir, label) {
  const target = path.join(dir, 'target');
  const { r, detail } = cargo(dir, ['test', '--locked', '--offline', '--test', 'cli'], {}, target);
  assert.match(r.stdout, /running [1-9][0-9]* tests?\n/, `${label}: ${detail}`);
  return { r, detail: `${label}: ${detail}` };
}

// The unchanged product prints each documented line and passes the CLI tests.
function runUnchanged(dir) {
  const lines = documented();
  for (const [name, m] of Object.entries(mutations)) {
    assert.equal(versionOutput(dir, m.env), lines[m.expect], `unchanged product prints a different line for ${name}`);
  }
  const { r, detail } = cliTests(dir, 'unchanged');
  assert.equal(r.status, 0, detail);
  assert.match(r.stdout, /test result: ok\. [1-9][0-9]* passed; 0 failed;/, detail);
}

// A product whose `version` output is wrong in one way must make the CLI tests fail.
function runMutation(dir, name) {
  assert.ok(Object.hasOwn(mutations, name), `unknown mutation: ${name}`);
  const m = mutations[name];
  const file = path.join(dir, mainFile);
  const original = fs.readFileSync(file, 'utf8');
  const cut = original.indexOf('#[cfg(test)]');
  const code = cut === -1 ? original : original.slice(0, cut);
  assert.equal(code.split(m.from).length, 2, `expected one source anchor for ${name}`);
  fs.writeFileSync(file, original.replace(m.from, m.to));
  try {
    const printed = versionOutput(dir, m.env);
    assert.notEqual(printed, documented()[m.expect], `the ${name} mutation did not change the output`);
    const { r, detail } = cliTests(dir, name);
    assert.notEqual(r.status, 0, `CLI tests did not reject the ${name} mutation (output ${JSON.stringify(printed)}): ${detail}`);
    assert.match(r.stdout, /test result: FAILED\. [0-9]+ passed; [1-9][0-9]* failed;/, detail);
  } finally {
    fs.writeFileSync(file, original);
  }
}
module.exports = { copy, runUnchanged, runMutation, mutations };

// Qualify these exact observer bytes using executable implementation controls.
// Normal acceptance never reads controls.json or replaces the candidate tests.
if (require.main === module) {
  const controls = JSON.parse(fs.readFileSync(path.join(root, `.kogen/intents/${slug}/controls.json`), 'utf8'));
  const fixture = process.argv[2];
  assert.ok(fixture === 'good' || fixture === 'bad', 'expected good or bad');
  const dir = copy();
  try {
    const patches = [controls.correct.files['tests/cli.rs'].patch];
    if (fixture === 'bad') patches.push(controls.wrong.find(w => w.name === 'success only').files['tests/cli.rs'].patch);
    for (const patch of patches) {
      const file = path.join(dir, 'control.patch');
      fs.writeFileSync(file, patch);
      const r = spawnSync('git', ['apply', file], { cwd: dir, encoding: 'utf8' });
      assert.equal(r.status, 0, `git apply failed: ${r.stderr}`);
      fs.rmSync(file);
    }
    runUnchanged(dir);
    for (const name of Object.keys(mutations)) runMutation(dir, name);
    process.stdout.write('observer accepted all controls\n');
  } catch (error) {
    process.stdout.write('observer rejected control\n');
    process.exitCode = 1;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

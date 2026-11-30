'use strict';

// Steps of the Intent quint-spec-replay-overhaul. They drive the debug binary
// of kogen-context on temporary Git checkouts with a temporary cache, read
// the Quint model of the index lifecycle, and run the Rust replay harness
// (the test target under tests/ that names every required path of the model)
// with `cargo test`, on the repository and on temporary copies of the crate.

const { After, BeforeAll, Given, Then, When, setDefaultTimeout } = require('@cucumber/cucumber');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

setDefaultTimeout(115000);

const P = 'quint-spec-replay-overhaul: ';
const repoRoot = path.resolve(__dirname, '..', '..');
const targetDir = process.env.CARGO_TARGET_DIR
  ? path.resolve(repoRoot, process.env.CARGO_TARGET_DIR)
  : path.join(repoRoot, 'target');
const binary = path.join(targetDir, 'debug', 'kogen-context');
const modelFile = path.join(repoRoot, '.kogen', 'intents', 'quint-spec-replay-overhaul', 'model.qnt');
const AGED_SECONDS = 1577836800; // 2020-01-01T00:00:00Z
const LITERAL = 'render';

let harnessRun = null;

BeforeAll({ timeout: 600000 }, function () {
  const args = ['build', '--locked', '--offline', '--bin', 'kogen-context'];
  const r = spawnSync('cargo', args, { cwd: repoRoot, encoding: 'utf8', timeout: 590000 });
  if (r.status !== 0) {
    throw new Error(`cargo ${args.join(' ')} failed in ${repoRoot} (status ${r.status}):\n${r.stdout}${r.stderr}`);
  }
});

After(function () {
  const s = this.qs;
  if (!s) return;
  try {
    fs.chmodSync(s.cache, 0o700);
  } catch (e) {
    // The cache directory may not exist.
  }
  fs.rmSync(s.dir, { recursive: true, force: true });
});

function world(w) {
  if (!w.qs) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'qsr-')));
    fs.mkdirSync(path.join(dir, 'home'));
    w.qs = { dir, cache: path.join(dir, 'cache'), home: path.join(dir, 'home'), commits: [], searches: [], noted: null, saved: null };
  }
  return w.qs;
}

function cleanEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith('GIT_') && k !== 'XDG_CACHE_HOME' && k !== 'HOME') env[k] = v;
  }
  return env;
}

function git(s, cwd, args) {
  const r = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...cleanEnv(),
      HOME: s.home,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Kogen',
      GIT_AUTHOR_EMAIL: 'kogen@example.invalid',
      GIT_AUTHOR_DATE: '2020-01-01T00:00:00Z',
      GIT_COMMITTER_NAME: 'Kogen',
      GIT_COMMITTER_EMAIL: 'kogen@example.invalid',
      GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z',
    },
  });
  assert.equal(r.status, 0, `git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function fnv1a(bytes) {
  let hash = 0xcbf29ce484222325n;
  for (const b of bytes) {
    hash ^= BigInt(b);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, '0');
}

function text(value) {
  return value.replace(/\\n/g, '\n');
}

function commit(s, name) {
  git(s, path.join(s.dir, name), ['add', '-A']);
  git(s, path.join(s.dir, name), ['commit', '-q', '-m', 'change']);
  s.commits.push(git(s, path.join(s.dir, name), ['rev-parse', 'HEAD']));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function age(s) {
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name !== '.git') walk(path.join(d, e.name));
      } else if (e.isFile()) {
        fs.utimesSync(path.join(d, e.name), AGED_SECONDS, AGED_SECONDS);
      }
    }
  };
  walk(path.join(s.dir, 'app'));
  await sleep(3200);
}

function search(s, emptyPath) {
  const root = path.join(s.dir, 'app');
  const env = { ...cleanEnv(), XDG_CACHE_HOME: s.cache, HOME: s.home };
  if (emptyPath) {
    const empty = path.join(s.dir, 'empty-path');
    fs.mkdirSync(empty, { recursive: true });
    env.PATH = empty;
  }
  const request = JSON.stringify({ version: 1, root, operation: 'search', literal: LITERAL, order: 'path' });
  const r = spawnSync(binary, ['request'], { input: request, encoding: 'utf8', env });
  s.searches.push({ status: r.status, stdout: r.stdout, stderr: r.stderr });
}

function cacheFiles(s, kind) {
  const dir = path.join(s.cache, 'kogen-context', 'index-v1', kind);
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
}

function cacheState(s) {
  const out = {};
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.lstatSync(p);
      if (st.isDirectory()) walk(p);
      else out[path.relative(s.cache, p)] = fnv1a(fs.readFileSync(p)) + ' ' + st.size + ' ' + st.mtimeMs;
    }
  };
  if (fs.existsSync(s.cache)) walk(s.cache);
  return out;
}

function commitFile(s) {
  return path.join(s.cache, 'kogen-context', 'index-v1', 'commits', s.commits[s.commits.length - 1]);
}

function treeFile(s) {
  const dir = path.join(s.cache, 'kogen-context', 'index-v1', 'trees');
  const root = fs.realpathSync(path.join(s.dir, 'app'));
  return path.join(dir, `${s.commits[s.commits.length - 1]}-${fnv1a(Buffer.from(root))}`);
}

function modelPaths() {
  const source = fs.readFileSync(modelFile, 'utf8');
  return [...source.matchAll(/^\s*run\s+([A-Za-z0-9_]+)\s*=/gm)].map((m) => m[1]);
}

function findHarness() {
  const names = modelPaths();
  assert.ok(names.length > 0, `${modelFile} declares no run`);
  const testsDir = path.join(repoRoot, 'tests');
  const stems = fs
    .readdirSync(testsDir)
    .filter((f) => f.endsWith('.rs'))
    .filter((f) => {
      const source = fs.readFileSync(path.join(testsDir, f), 'utf8');
      return names.every((n) => source.includes(n));
    })
    .map((f) => f.slice(0, -3));
  assert.ok(stems.length >= 1, `no test target under tests/ names every required path of the model: ${names.join(', ')}`);
  return stems[0];
}

function cargoTest(cwd, stem, target) {
  const args = ['test', '--locked', '--offline', '--test', stem, '--', '--nocapture', '--test-threads=1'];
  const env = { ...process.env };
  if (target) env.CARGO_TARGET_DIR = target;
  const r = spawnSync('cargo', args, { cwd, encoding: 'utf8', env, timeout: 100000 });
  return { status: r.status, output: `${r.stdout}${r.stderr}`, command: `cargo ${args.join(' ')} in ${cwd}` };
}

function mainHarness() {
  if (!harnessRun) harnessRun = cargoTest(repoRoot, findHarness());
  return harnessRun;
}

function replayed(output, id) {
  return output.split('\n').filter((line) => line === `replayed ${id}`).length;
}

function copyCrate(s, stem) {
  const copy = path.join(s.dir, 'crate');
  fs.mkdirSync(path.join(copy, 'tests'), { recursive: true });
  for (const f of ['Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml']) fs.copyFileSync(path.join(repoRoot, f), path.join(copy, f));
  fs.cpSync(path.join(repoRoot, 'src'), path.join(copy, 'src'), { recursive: true });
  fs.copyFileSync(path.join(repoRoot, 'tests', `${stem}.rs`), path.join(copy, 'tests', `${stem}.rs`));
  const model = path.join(copy, path.relative(repoRoot, modelFile));
  fs.mkdirSync(path.dirname(model), { recursive: true });
  fs.copyFileSync(modelFile, model);
  return { copy, model };
}

Given(P + 'a Git checkout {string} committed with these files:', function (name, table) {
  assert.equal(name, 'app');
  const s = world(this);
  for (const row of table.hashes()) {
    const file = path.join(s.dir, name, row.path);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text(row.content));
  }
  git(s, path.join(s.dir, name), ['init', '-q']);
  commit(s, name);
});

Given(P + 'the files of the checkout are more than 2 seconds old', async function () {
  await age(world(this));
});

When(P + 'I wait until more than 2 seconds have passed', async function () {
  await sleep(3200);
});

When(P + 'I search {string} for {string}', function (name, literal) {
  assert.equal(name, 'app');
  assert.equal(literal, LITERAL);
  search(world(this), false);
});

When(P + 'I search {string} for {string} with an empty PATH', function (name, literal) {
  assert.equal(name, 'app');
  assert.equal(literal, LITERAL);
  search(world(this), true);
});

When(P + 'I write {string} in {string} with content {string}', function (rel, name, content) {
  const file = path.join(world(this).dir, name, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text(content));
});

When(P + 'I delete {string} from {string}', function (rel, name) {
  fs.rmSync(path.join(world(this).dir, name, rel));
});

When(P + 'I commit the changes of {string}', function (name) {
  commit(world(this), name);
});

When(P + 'I note the cache files', function () {
  const s = world(this);
  s.noted = cacheState(s);
});

When(P + 'I note the commit index and the tree snapshot of {string}', function (name) {
  const s = world(this);
  s.saved = { commit: fs.readFileSync(commitFile(s)), tree: fs.readFileSync(treeFile(s)) };
});

When(P + 'I truncate the commit index and the tree snapshot of {string} by one byte each', function (name) {
  const s = world(this);
  for (const file of [commitFile(s), treeFile(s)]) {
    const bytes = fs.readFileSync(file);
    fs.writeFileSync(file, bytes.subarray(0, bytes.length - 1));
  }
});

When(P + 'I make the cache directory read-only', function () {
  const s = world(this);
  fs.mkdirSync(s.cache);
  fs.chmodSync(s.cache, 0o500);
  try {
    fs.writeFileSync(path.join(s.cache, 'probe'), 'x');
    fs.rmSync(path.join(s.cache, 'probe'));
    s.cacheWritable = true;
  } catch (e) {
    s.cacheWritable = false;
  }
});

Then(P + 'every search exited with status 0 and printed nothing on stderr', function () {
  const s = world(this);
  assert.ok(s.searches.length > 0, 'no search ran');
  s.searches.forEach((r, i) => {
    assert.equal(r.status, 0, `search ${i + 1} exited with ${r.status}: ${r.stderr}`);
    assert.equal(r.stderr, '', `search ${i + 1} wrote to stderr`);
  });
});

Then(P + 'the matches of search {int} are exactly:', function (n, table) {
  const r = world(this).searches[n - 1];
  assert.ok(r, `search ${n} did not run`);
  const packet = JSON.parse(r.stdout);
  assert.equal(packet.operation, 'search');
  const actual = packet.matches.map((m) => `${m.path}:${m.line}`);
  const expected = table.hashes().map((row) => `${row.path}:${row.line}`);
  assert.deepEqual(actual, expected);
});

Then(P + 'the cache holds exactly {int} commit index file(s) and {int} tree snapshot file(s)', function (commits, trees) {
  const s = world(this);
  assert.equal(cacheFiles(s, 'commits').length, commits, `commit indexes: ${cacheFiles(s, 'commits')}`);
  assert.equal(cacheFiles(s, 'trees').length, trees, `tree snapshots: ${cacheFiles(s, 'trees')}`);
  const all = Object.keys(cacheState(s));
  assert.equal(all.length, commits + trees, `cache files: ${all.join(', ')}`);
});

Then(P + 'the cache holds the commit index of each of the {int} commits of {string}', function (n, name) {
  const s = world(this);
  assert.equal(s.commits.length, n);
  assert.deepEqual(cacheFiles(s, 'commits'), [...s.commits].sort());
});

Then(P + 'the cache files are unchanged since they were noted', function () {
  const s = world(this);
  assert.deepEqual(cacheState(s), s.noted);
});

Then(P + 'the cache directory is still empty', function () {
  const s = world(this);
  assert.deepEqual(Object.keys(cacheState(s)), []);
});

Then(P + 'the commit index of {string} is byte for byte what it was and its tree snapshot has its former length', function (name) {
  const s = world(this);
  assert.ok(fs.readFileSync(commitFile(s)).equals(s.saved.commit), 'the commit index was not rebuilt to its former bytes');
  assert.equal(fs.readFileSync(treeFile(s)).length, s.saved.tree.length, 'the tree snapshot was not rebuilt');
});

Then(P + 'the tree snapshot of {string} was replaced and its commit index was not', function (name) {
  const s = world(this);
  assert.ok(fs.readFileSync(commitFile(s)).equals(s.saved.commit), 'the commit index changed');
  assert.ok(!fs.readFileSync(treeFile(s)).equals(s.saved.tree), 'the racy tree snapshot was not replaced');
});

Given(P + 'the model declares exactly these required paths:', function (table) {
  assert.deepEqual(modelPaths(), table.hashes().map((row) => row.id));
});

When(P + 'I run the Rust replay harness', function () {
  mainHarness();
});

Then(P + 'the harness exited with status 0 and every test of it passed', function () {
  const r = mainHarness();
  assert.equal(r.status, 0, `${r.command} exited with ${r.status}:\n${r.output}`);
  const result = /test result: ok\. (\d+) passed; 0 failed; 0 ignored/.exec(r.output);
  assert.ok(result && Number(result[1]) >= 1, `${r.command} reported no passing test:\n${r.output}`);
});

Then(P + 'the Rust replay harness replayed the path {string} exactly once', function (id) {
  const r = mainHarness();
  assert.equal(replayed(r.output, id), 1, `${r.command}: line "replayed ${id}" appeared ${replayed(r.output, id)} times (status ${r.status}):\n${r.output}`);
});

Then(P + 'the harness replayed each required path exactly once', function () {
  const r = mainHarness();
  for (const id of modelPaths()) {
    assert.equal(replayed(r.output, id), 1, `${r.command}: line "replayed ${id}" appeared ${replayed(r.output, id)} times:\n${r.output}`);
  }
});

Then(P + 'the harness printed one evidence line naming the model, git and kogen-context versions it ran with', function () {
  const r = mainHarness();
  const lines = r.output.split('\n').filter((line) => line.startsWith('evidence '));
  assert.equal(lines.length, 1, `evidence lines: ${lines.length}\n${r.output}`);
  const gitVersion = spawnSync('git', ['--version'], { encoding: 'utf8' }).stdout.trim();
  const toolVersion = spawnSync(binary, ['version'], { encoding: 'utf8' }).stdout.trim();
  const model = fnv1a(fs.readFileSync(modelFile));
  assert.equal(lines[0], `evidence model=${model} git=${gitVersion} kogen-context=${toolVersion}`);
});

Given(P + 'a copy of the crate whose model declares the extra required path {string}', function (extra) {
  world(this).mutation = { kind: 'extra', extra };
});

Given(P + 'a copy of the crate whose binary never replaces a racy snapshot', function () {
  world(this).mutation = { kind: 'racy' };
});

When(P + 'I run the Rust replay harness in the copy', function () {
  const s = world(this);
  let stem;
  try {
    stem = findHarness();
  } catch (e) {
    s.copyRun = { status: null, output: String(e.message), command: 'finding the replay harness' };
    return;
  }
  const { copy, model } = copyCrate(s, stem);
  if (s.mutation.kind === 'extra') {
    fs.appendFileSync(model, `\nmodule extra {\n  run ${s.mutation.extra} = true\n}\n`);
  } else {
    const file = path.join(copy, 'src', 'index.rs');
    const source = fs.readFileSync(file, 'utf8');
    const from = 'Some(snapshot) if !snapshot.is_stale_at(format::now_ns()) => Some((snapshot, false)),';
    assert.ok(source.includes(from), 'src/index.rs no longer has the snapshot staleness check');
    fs.writeFileSync(file, source.replace(from, 'Some(snapshot) => Some((snapshot, false)),'));
  }
  s.copyRun = cargoTest(copy, stem, path.join(s.dir, 'copy-target'));
});

Then(P + 'the copy harness failed and its output names {string}', function (id) {
  const r = world(this).copyRun;
  assert.ok(r.status !== 0 && r.status !== null, `${r.command} did not run and fail (status ${r.status}):\n${r.output}`);
  assert.ok(r.output.includes(id), `${r.command} output does not name ${id}:\n${r.output}`);
});

Then(P + 'the copy harness never reported the path {string} as replayed', function (id) {
  const r = world(this).copyRun;
  assert.equal(replayed(r.output, id), 0, `${r.command} reported ${id} as replayed:\n${r.output}`);
});

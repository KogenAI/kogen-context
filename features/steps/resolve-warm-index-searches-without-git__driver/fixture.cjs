'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');
const readline = require('node:readline');
const repo = path.resolve(__dirname, '../../..');
let compiled;
function run(command, args, options = {}) {
  const r = spawnSync(command, args, { cwd: repo, encoding: 'utf8', timeout: 90000, maxBuffer: 8 << 20, ...options });
  assert.equal(r.status, 0, `${command} ${args.join(' ')}: status ${r.status}, error ${r.error}\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}
function build() {
  if (compiled) return compiled;
  const deadline = Date.now() + 108000;
  run('cargo', ['build', '--locked', '--offline', '--quiet'], { timeout: 103000 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reftable-driver-'));
  fs.cpSync(path.join(repo, 'src'), path.join(dir, 'src'), { recursive: true });
  const main = path.join(dir, 'src/main.rs');
  let text = fs.readFileSync(main, 'utf8');
  assert.ok(text.includes('fn main() -> ExitCode {'), 'locate existing CLI main');
  text = text.replace('fn main() -> ExitCode {', 'fn product_main() -> ExitCode {');
  fs.writeFileSync(main, text + '\n' + fs.readFileSync(path.join(__dirname, 'entry.rs'), 'utf8'));
  const driver = path.join(dir, 'driver');
  run('rustc', ['--edition=2024', '-Awarnings', main, '-o', driver], { timeout: Math.max(1, deadline - Date.now()), env: { ...process.env, CARGO_PKG_VERSION: '0.1.0' } });
  const target = path.resolve(repo, process.env.CARGO_TARGET_DIR || 'target');
  compiled = { driver, binary: path.join(target, 'debug/kogen-context'), dir };
  return compiled;
}
function fixture(format, count, literal, hit, miss) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'reftable-fixture-')));
  const root = path.join(dir, 'checkout');
  fs.mkdirSync(root);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  Object.assign(env, { HOME: path.join(dir, 'home'), XDG_CACHE_HOME: path.join(dir, 'cache'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'Kogen', GIT_AUTHOR_EMAIL: 'kogen@example.invalid', GIT_COMMITTER_NAME: 'Kogen', GIT_COMMITTER_EMAIL: 'kogen@example.invalid' });
  fs.mkdirSync(env.HOME);
  const s = { dir, root, env, literal, count, hit, miss };
  git(s, ['init', '-q', `--ref-format=${format}`]);
  fs.writeFileSync(path.join(root, 'hit.txt'), hit + '\n');
  for (let n = 1; n < count; n++) fs.writeFileSync(path.join(root, `miss-${n}.txt`), miss + '\n');
  git(s, ['add', '-A']);
  git(s, ['commit', '-qm', 'first']);
  s.first = git(s, ['rev-parse', 'HEAD']).trim();
  const blocked = path.join(dir, 'no-git'); fs.mkdirSync(blocked);
  s.log = path.join(dir, 'git-calls');
  fs.writeFileSync(s.log, '');
  fs.writeFileSync(path.join(blocked, 'git'), '#!/bin/sh\nprintf "git\\n" >> "$REF_ACCEPTANCE_LOG"\nexit 127\n', { mode: 0o755 });
  s.blocked = { ...env, PATH: blocked, REF_ACCEPTANCE_LOG: s.log };
  return s;
}
function git(s, args) { return run('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: s.root, env: s.env }); }
function state(dir) {
  const out = {};
  function walk(d) {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n); const st = fs.lstatSync(p);
      if (st.isDirectory()) walk(p);
      else out[path.relative(dir, p)] = [st.size, st.mtimeMs, st.ctimeMs, require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex')];
    }
  }
  if (fs.existsSync(dir)) walk(dir);
  return out;
}
function warm(s) {
  const { binary, driver } = build();
  const aged = new Date('2020-01-01T00:00:00Z');
  for (const n of fs.readdirSync(s.root)) if (n !== '.git') fs.utimesSync(path.join(s.root, n), aged, aged);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3200);
  const args = ['search', s.root, s.literal];
  run(binary, args, { env: s.env });
  const cache = path.join(s.env.XDG_CACHE_HOME, 'kogen-context/index-v1');
  assert.ok(fs.existsSync(path.join(cache, 'commits', s.first)), 'cold search populated commit index');
  assert.ok(fs.readdirSync(path.join(cache, 'trees')).some(n => n.startsWith(s.first + '-')), 'cold search populated root snapshot');
  const plain = path.join(s.dir, 'plain'); fs.mkdirSync(plain);
  for (const n of fs.readdirSync(s.root)) if (n !== '.git') fs.copyFileSync(path.join(s.root, n), path.join(plain, n));
  const expected = JSON.parse(run(binary, ['search', plain, s.literal], { env: s.blocked }));
  const before = { cache: state(cache), checkout: state(s.root) };
  const actual = JSON.parse(run(binary, args, { env: s.blocked }));
  const candidates = run(driver, ['candidates', s.root, s.literal], { env: s.blocked }).trim().split('\n');
  return { expected, actual, candidates, calls: fs.readFileSync(s.log, 'utf8'), before, after: { cache: state(cache), checkout: state(s.root) } };
}
function assertWarm(r, s, maxCalls) {
  assert.deepEqual(r.actual, r.expected, 'warm search matches full scan');
  assert.deepEqual(r.actual.matches, [{ path: 'hit.txt', line: 1, column: s.hit.indexOf(s.literal) + 1, text: s.hit }], 'visible exact matches');
  assert.deepEqual(r.candidates, ['hit.txt'], 'warm cache must avoid the full-scan fallback');
  assert.equal(r.calls.split('\n').filter(Boolean).length, maxCalls, 'Git subprocess calls at both record counts');
  assert.deepEqual(r.after, r.before, 'warm search writes neither checkout nor cache');
}
async function moved(s) {
  const { driver } = build();
  git(s, ['commit', '--allow-empty', '-qm', 'second']);
  s.second = git(s, ['rev-parse', 'HEAD']).trim();
  assert.notEqual(s.first, s.second, 'two distinct commits');
  git(s, ['update-ref', 'HEAD', s.first]);
  const child = spawn(driver, ['head', s.root], { env: s.blocked, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let stderr = ''; child.stderr.on('data', b => { stderr += b; });
  const exited = new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', (code, signal) => resolve({ code, signal })); });
  const timer = setTimeout(() => child.kill('SIGKILL'), 15000);
  try {
    child.stdin.write('lookup\n'); const first = await lines.next();
    git(s, ['update-ref', 'HEAD', s.second]);
    child.stdin.write('lookup\n'); const second = await lines.next();
    child.stdin.end(); const end = await exited;
    assert.deepEqual(end, { code: 0, signal: null }, `head driver: ${stderr}`);
    assert.equal(stderr, '');
    return { first: first.value, second: second.value, calls: fs.readFileSync(s.log, 'utf8') };
  } finally { clearTimeout(timer); child.kill(); }
}
function assertMoved(r, s) {
  assert.equal(r.first, s.first, 'initial in-process HEAD id');
  assert.equal(r.second, s.second, 'moved in-process HEAD id must be current, not previous');
  assert.notEqual(r.second, r.first, 'HEAD changed');
  assert.equal(r.calls, '', 'HEAD lookups start no Git subprocess');
}
function cleanup(s) { fs.rmSync(s.dir, { recursive: true, force: true }); }
function cleanupBuild() { if (compiled) { fs.rmSync(compiled.dir, { recursive: true, force: true }); compiled = undefined; } }
module.exports = { build, fixture, warm, moved, assertWarm, assertMoved, cleanup, cleanupBuild };
if (require.main === module) {
  (async () => {
    const [mode, kind, polarity] = process.argv.slice(2);
    assert.equal(mode, 'observer'); assert.ok(['warm', 'moved'].includes(kind)); assert.ok(['good', 'bad'].includes(polarity));
    const data = JSON.parse(fs.readFileSync(path.join(repo, '.kogen/intents/resolve-warm-index-searches-without-git/observer-fixtures.json'), 'utf8'));
    const s = data.fixture;
    if (kind === 'warm') {
      const r = data.warm; if (polarity === 'bad') r.candidates.push('miss-1.txt');
      assertWarm(r, s, 0);
    } else {
      const r = data.moved; if (polarity === 'bad') r.second = r.first;
      assertMoved(r, s);
    }
    console.log('observer accepted');
  })().catch(e => { console.log(`observer rejected: ${e.message.split('\n')[0]}`); process.exitCode = 1; });
}

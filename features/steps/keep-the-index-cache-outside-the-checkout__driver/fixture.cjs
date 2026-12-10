'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const repo = path.resolve(__dirname, '../../..');
const target = process.env.CARGO_TARGET_DIR ? path.resolve(repo, process.env.CARGO_TARGET_DIR) : path.join(repo, 'target');
const binary = path.join(target, 'debug', 'kogen-context');

function run(command, args, options = {}) {
  return spawnSync(command, args, { cwd: repo, encoding: 'utf8', timeout: 10000, ...options });
}
function succeeded(result, command) {
  assert.equal(result.status, 0, `${command}: status=${result.status}, error=${result.error || ''}\n${result.stdout}${result.stderr}`);
}
function build() {
  const args = ['build', '--locked', '--offline', '--bin', 'kogen-context'];
  succeeded(run('cargo', args, { timeout: 95000 }), `cargo ${args.join(' ')}`);
}
function fixture(rows) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'outside-checkout-cache-')));
  const s = { dir, top: path.join(dir, 'checkout'), home: path.join(dir, 'home') };
  fs.mkdirSync(s.home);
  s.root = path.join(s.top, 'src');
  for (const row of rows) {
    const file = path.join(s.top, row.path);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, row.text + '\n');
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !['HOME', 'XDG_CACHE_HOME'].includes(key)));
  s.env = { ...env, HOME: s.home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (args) => {
    const result = run('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'user.name=Kogen', '-c', 'user.email=kogen@example.invalid', ...args], { cwd: s.top, env: s.env });
    succeeded(result, `git ${args.join(' ')}`);
    return result.stdout.trim();
  };
  git(['init', '-q']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'fixture']);
  s.commit = git(['rev-parse', 'HEAD']);
  return s;
}
function destination(s, inside) {
  s.base = path.join(inside ? s.top : s.dir, 'cache');
  s.cache = path.join(s.base, 'kogen-context');
  s.env.XDG_CACHE_HOME = s.base;
  assert.equal(fs.existsSync(s.base), false, 'fixture cache must start absent');
}
function inventory(dir) {
  const entries = {};
  function walk(current) {
    if (!fs.existsSync(current)) return;
    for (const name of fs.readdirSync(current).sort()) {
      const file = path.join(current, name);
      const stat = fs.lstatSync(file);
      entries[path.relative(dir, file)] = stat.isDirectory() ? 'directory' : [fs.readFileSync(file).toString('base64'), stat.mtimeMs];
      if (stat.isDirectory()) walk(file);
    }
  }
  walk(dir);
  return entries;
}
function seedOldFiles(s) {
  for (const kind of ['commits', 'trees']) {
    const file = path.join(s.cache, 'index-v1', kind, '.old.tmp');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'leave this old cache file alone\n');
    fs.utimesSync(file, new Date('2020-01-01T00:00:00Z'), new Date('2020-01-01T00:00:00Z'));
  }
  s.before = inventory(s.base);
}
function search(s, literal) {
  return run(binary, ['search', s.root, literal], { env: s.env });
}
function packet(result, expected) {
  succeeded(result, 'kogen-context search');
  assert.equal(result.stderr, '', 'search stderr');
  assert.deepEqual(JSON.parse(result.stdout), expected, 'search packet including matching lines');
}
function unchanged(s) {
  assert.deepEqual(inventory(s.base), s.before, 'cache files were published, changed or pruned inside the checkout');
}
function published(s) {
  for (const kind of ['commits', 'trees']) {
    const dir = path.join(s.cache, 'index-v1', kind);
    assert.ok(fs.existsSync(dir), `missing ${kind} index directory`);
    const files = fs.readdirSync(dir).filter((name) => kind === 'commits' ? name === s.commit : new RegExp(`^${s.commit}-[0-9a-f]{16}$`).test(name));
    assert.equal(files.length, 1, `missing ${kind} index for the fixture commit`);
    const stat = fs.statSync(path.join(dir, files[0]));
    assert.ok(stat.isFile() && stat.size > 0, `${kind} index is not a nonempty regular file`);
  }
}
module.exports = { build, fixture, destination, seedOldFiles, search, packet, unchanged, published };

// Focused observer qualification. The known-good packet and index files come
// from the actual CLI on an outside-cache fixture, not a scripted transport.
if (require.main === module) {
  const mode = process.argv[2];
  assert.ok(['good', 'bad'].includes(mode));
  const s = fixture([{ path: 'src/hit.txt', text: 'first needle' }]);
  try {
    destination(s, false);
    const result = search(s, 'needle');
    const expected = { query: 'needle', matches: [{ path: 'hit.txt', line: 1, column: 7, text: 'first needle' }], truncated: false };
    packet(result, expected);
    published(s);
    seedOldFiles(s);
    unchanged(s);
    if (mode === 'good') {
      console.log('observer accepted real search and cache states');
    } else {
      const reject = (name, action) => assert.throws(action, undefined, `observer accepted ${name}`);
      const wrong = JSON.parse(result.stdout);
      wrong.matches = [];
      reject('wrong matches', () => packet({ ...result, stdout: JSON.stringify(wrong) }, expected));
      for (const kind of ['commits', 'trees']) {
        const dir = path.join(s.cache, 'index-v1', kind);
        fs.renameSync(dir, dir + '.saved');
        reject(`missing ${kind}`, () => published(s));
        fs.renameSync(dir + '.saved', dir);
      }
      const extra = path.join(s.cache, 'new-index');
      fs.writeFileSync(extra, 'unexpected publication');
      reject('publication', () => unchanged(s));
      fs.unlinkSync(extra);
      fs.unlinkSync(path.join(s.cache, 'index-v1', 'trees', '.old.tmp'));
      reject('pruning', () => unchanged(s));
      console.log('observer rejected wrong matches, missing commit, missing tree, publication and pruning');
      process.exitCode = 23;
    }
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
}

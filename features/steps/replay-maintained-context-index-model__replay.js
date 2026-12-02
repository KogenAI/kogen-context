'use strict';
const { When, Then } = require('@cucumber/cucumber');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync, execFileSync } = require('node:child_process');
const { completed, refused } = require('./replay-maintained-context-index-model__driver/observe.cjs');
const p = 'replay-maintained-context-index-model: ';
const root = path.resolve(__dirname, '../..');
const historical = '.kogen/intents/quint-spec-replay-overhaul';
const model = '.kogen/models/quint-spec-replay-overhaul/model.qnt';
const command = 'cargo test --locked --offline --test lifecycle -- --nocapture';
const bounded = { timeout: 119000 };
function replay(cwd) {
  const env = { ...process.env, PATH: execFileSync('getconf', ['PATH'], {encoding:'utf8'}).trim() + ':' + process.env.PATH };
  if (cwd !== root) env.CARGO_TARGET_DIR = path.join(cwd, 'target');
  const r = spawnSync('cargo', command.split(' ').slice(1), {cwd, env, encoding:'utf8', timeout:110000});
  if (r.error) throw r.error;
  return {text: r.stdout + r.stderr, status:r.status};
}
When(p + 'I consult the index lifecycle example in the CLI contract', function () {
  this.contract = fs.readFileSync(path.join(root, 'contract/README.md'), 'utf8');
});
Then(p + 'it links the maintained model and shows the executable native replay', function () {
  assert.ok(this.contract.includes('](../' + model + ')'), 'CLI contract does not link ' + model);
  assert.ok(this.contract.split('\n').some(line => line.trim() === command), 'CLI contract does not demonstrate ' + command);
});
Then(p + 'running it compares the path-ordered render packets and completes these paths in order:', bounded, function (table) {
  const names = table.raw().map(row => row[0]);
  const {text,status} = replay(root);
  this.attach(text);
  assert.ok(completed(text, status, fs.readFileSync(path.join(root, model)), names), `${command}: expected completed ${names.join(', ')}; status ${status}:\n${text}`);
});
Then(p + 'the approved lifecycle Intent is byte-identical to the source revision', function () {
  const digests = {
    'acceptance.feature':'1012295d55cf4ea32e459c863a0515a697ff3fb99cddafc6984c1da3e9b56154',
    'controls.json':'6b7a98af15a52a3c153c6296142345c51c38e2e14ccc76a7deb96266e5c18e2d',
    'intent.md':'c288df5f73882ca4b016809e8308da44158860727362d05a9ec59e454134ddaf',
    'model.qnt':'68238cfb144ccd811fad0e1453b0dc1af2879e3519e6d1ed7a235b628c95e93e'
  };
  const dir = path.join(root, historical);
  assert.deepEqual(fs.readdirSync(dir).sort(), Object.keys(digests).sort());
  for (const [file, hash] of Object.entries(digests)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,file))).digest('hex'), hash, file);
});
When(p + 'I run the lifecycle test in a copy with only the maintained model extended by run unsupportedPath = coldBuild', bounded, function () {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'context-replay-'));
  try {
    for (const file of ['Cargo.toml','Cargo.lock','rust-toolchain.toml','src','tests/lifecycle.rs',historical,model]) {
      const dest = path.join(cwd,file);
      fs.mkdirSync(path.dirname(dest), {recursive:true});
      fs.cpSync(path.join(root,file),dest,{recursive:true});
    }
    const target = path.join(cwd,model);
    const source = fs.readFileSync(target,'utf8');
    const extended = source.replace(/}\s*$/, '  run unsupportedPath = coldBuild\n}\n');
    assert.notEqual(source,extended,'expected the lifecycle module closing brace');
    fs.writeFileSync(target,extended);
    this.rejection = replay(cwd);
  } finally { fs.rmSync(cwd,{recursive:true,force:true}); }
});
Then(p + 'the harness rejects unsupportedPath before replaying any path', function () {
  const {text,status} = this.rejection;
  this.attach(text);
  assert.ok(refused(text,status,'unsupportedPath'),`${command}: expected unsupportedPath refusal, got status ${status}:\n${text}`);
});

'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const slug = 'cli-read-stdout-write-failure';
const writeLine = 'pub(crate) fn write_line(text: &str) -> bool {\n';
const message = '                "cannot write to standard output",\n';
const status = 'ExitCode::from(refusal.exit_status())';
// Each mutation changes only the read command, in a disposable copy of src/main.rs.
const mutations = {
  'changed read refusal text': [message, '                if args[0] == "read" { "cannot write to standard output!" } else { "cannot write to standard output" },\n'],
  'changed read exit status': [status, 'ExitCode::from(if refusal.code == "output_failed" && args[0] == "read" { 3 } else { refusal.exit_status() })'],
  // Lowers the file-size limit to 16 bytes before the read packet is written:
  // 16 bytes of the packet reach standard output, then the write fails as before.
  'read packet prefix on standard output': [writeLine, writeLine +
    '    if text.starts_with("{\\"path\\"") {\n' +
    '        #[repr(C)]\n        struct RLimit { cur: u64, max: u64 }\n' +
    '        unsafe extern "C" { fn setrlimit(resource: i32, limit: *const RLimit) -> i32; }\n' +
    '        let limit = RLimit { cur: 16, max: 16 };\n' +
    '        unsafe { setrlimit(1, &limit) };\n    }\n'],
};
function copy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'read-stdout-failure-'));
  for (const f of ['Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'src']) {
    fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
  }
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.copyFileSync(path.join(root, 'tests/cli.rs'), path.join(dir, 'tests/cli.rs'));
  return dir;
}
function run(dir, mutation) {
  const file = path.join(dir, 'src/main.rs');
  const original = fs.readFileSync(file, 'utf8');
  if (mutation !== 'unchanged') {
    assert.ok(Object.hasOwn(mutations, mutation), `unknown mutation: ${mutation}`);
    const [from, to] = mutations[mutation];
    assert.equal(original.split(from).length, 2, `expected one source anchor for ${mutation}`);
    fs.writeFileSync(file, original.replace(from, to));
  }
  try {
    const args = ['test', '--locked', '--offline', '--test', 'cli'];
    const r = spawnSync('cargo', args, {
      cwd: dir, encoding: 'utf8', timeout: 100000,
      env: { ...process.env, CARGO_TARGET_DIR: path.join(dir, 'target') },
    });
    const detail = `cargo ${args.join(' ')} (${mutation}), status=${r.status}, signal=${r.signal}, error=${r.error}\n${r.stdout || ''}${r.stderr || ''}`;
    assert.equal(r.error, undefined, detail);
    assert.equal(r.signal, null, detail);
    assert.match(r.stdout, /running [1-9][0-9]* tests?\n/, detail);
    if (mutation === 'unchanged') {
      assert.equal(r.status, 0, detail);
      assert.match(r.stdout, /test result: ok\. [1-9][0-9]* passed; 0 failed;/, detail);
    } else {
      assert.notEqual(r.status, 0, `cli tests did not reject ${mutation}: ${detail}`);
      assert.match(r.stdout, /test result: FAILED\. [0-9]+ passed; [1-9][0-9]* failed;/, detail);
    }
  } finally {
    fs.writeFileSync(file, original);
  }
}
module.exports = { copy, run };

// Qualify these exact observer bytes using executable implementation controls.
// Normal acceptance never reads controls.json or replaces the candidate tests.
if (require.main === module) {
  const controls = JSON.parse(fs.readFileSync(path.join(root, `.kogen/intents/${slug}/controls.json`), 'utf8'));
  const fixture = process.argv[2];
  assert.ok(fixture === 'good' || fixture === 'bad', 'expected good or bad');
  const dir = copy();
  try {
    const patches = [controls.correct.files['tests/cli.rs'].patch];
    if (fixture === 'bad') patches.push(controls.wrong.find(w => w.name === 'standard error only').files['tests/cli.rs'].patch);
    for (const patch of patches) {
      const file = path.join(dir, 'control.patch');
      fs.writeFileSync(file, patch);
      const r = spawnSync('git', ['apply', file], { cwd: dir, encoding: 'utf8' });
      assert.equal(r.status, 0, `git apply failed: ${r.stderr}`);
      fs.rmSync(file);
    }
    run(dir, 'unchanged');
    for (const mutation of Object.keys(mutations)) run(dir, mutation);
    process.stdout.write('observer accepted all controls\n');
  } catch (error) {
    process.stdout.write('observer rejected control\n');
    process.exitCode = 1;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

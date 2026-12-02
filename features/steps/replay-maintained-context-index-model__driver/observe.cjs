'use strict';
const fs = require('node:fs');

function completed(text, status, model, names) {
  let h = 0xcbf29ce484222325n;
  for (const byte of model) h = BigInt.asUintN(64, (h ^ BigInt(byte)) * 0x100000001b3n);
  const evidence = `evidence model=${h.toString(16).padStart(16, '0')} git=git version `;
  const lines = text.split(/\r?\n/);
  return status === 0 && lines.some(line => line.startsWith(evidence) && line.includes(' kogen-context=kogen-context ')) &&
    JSON.stringify(lines.filter(line => line.startsWith('replayed '))) === JSON.stringify(names.map(n => 'replayed ' + n)) &&
    lines.some(line => line.includes('test result: ok.') && /\b[1-9]\d* passed; 0 failed;/.test(line));
}
function refused(text, status, name) {
  return status !== null && status !== 0 && text.split(/\r?\n/).includes(`the required path ${name} of the model has no replay in the harness`) &&
    text.includes('test result: FAILED.') && !/^replayed /m.test(text);
}
module.exports = { completed, refused };
if (require.main === module) {
  const [mode, file] = process.argv.slice(2);
  const text = fs.readFileSync(0, 'utf8');
  if (mode === 'refusal') process.exitCode = refused(text, 101, 'unsupportedPath') ? 0 : 1;
  else {
    const model = fs.readFileSync(file);
    const names = Array.from(model.toString().matchAll(/^\s*run\s+(\w+)\s*=/gm), m => m[1]);
    process.exitCode = completed(text, 0, model, names) ? 0 : 1;
  }
}

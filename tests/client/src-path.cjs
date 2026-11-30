// Where a source file lives now: tests name files by their old path under src/, and the modules both screens share
// moved to src/shared/ (same name, same sub-folder). Not a test file (the runner only picks *.test.cjs).
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '../../src');

function srcPath(...parts) {
  const rel = path.join(...parts);
  const direct = path.join(SRC, rel);
  if (fs.existsSync(direct)) return direct;
  const shared = path.join(SRC, 'shared', rel);
  return fs.existsSync(shared) ? shared : direct;
}

module.exports = srcPath;
module.exports.SRC = SRC;

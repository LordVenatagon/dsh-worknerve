// Fixed paths relative to the trusted launcher. No path or trust decision
// from a package, a terminal command, browser, environment or DSH_HOME.
'use strict';
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const project = resolve(__dirname, '../examples/change-desk');

function bounded(file, max) {
  const meta = fs.lstatSync(file);
  if (!meta.isFile() || meta.nlink !== 1 || meta.size > max || fs.realpathSync(file) !== file)
    throw Error('Invalid trial file');
  const fd = fs.openSync(file, 'r');
  try {
    const actual = fs.fstatSync(fd);
    if (actual.dev !== meta.dev || actual.ino !== meta.ino || !actual.isFile() || actual.size > max)
      throw Error('Trial file replaced');
    const buffer = Buffer.alloc(max + 1);
    const count = fs.readSync(fd, buffer);
    if (count !== actual.size) throw Error('Incomplete trial file');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, count));
  } finally { fs.closeSync(fd); }
}

exports.policy = () => bounded(join(__dirname, 'trial-policy', 'change-desk.json'), 4096);
exports.report = () => bounded(join(project, 'report.json'), 2048);
exports.distributed = () => bounded(join(project, 'schedule.json'), 2048);
exports.source = () => bounded(join(project, 'source.json'), 65536);
exports.personal = () => bounded(join(process.env.DSH_HOME, 'schedule.json'), 2048);

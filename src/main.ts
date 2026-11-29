import { writeSync } from 'node:fs';
import { isatty } from 'node:tty';
import { cli, hasCode, writeAll, type Write } from './cli';

const writerTo = (descriptor: 1 | 2): Write => {
  if (isatty(descriptor)) {
    const terminal = descriptor === 1 ? process.stdout : process.stderr;
    return (text) => terminal.write(text);
  }
  return (text) => writeAll((bytes) => writeSync(descriptor, bytes), text);
};

try {
  process.exitCode = cli(process.argv.slice(2), writerTo(1), writerTo(2));
} catch (error) {
  if (!hasCode(error, 'EPIPE')) {
    throw error;
  }
}

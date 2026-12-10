import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const TIMEOUT = 30000;

const projectRoot = join(import.meta.dirname, '..', '..');
const mainArguments = ['--import', 'tsx', join(projectRoot, 'src', 'main.ts')];

const ENDLESS_OUTPUT = `
var block = "0123456789abcdef";
for (var i = 0; i < 12; i = i + 1) block = block + block;
while (true) print block;
`;

let directory = '';
let scripts = 0;

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'lox-main-'));
});

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

const scriptWith = (source: string): string => {
  scripts += 1;
  const path = join(directory, `program-${scripts}.lox`);
  writeFileSync(path, source);
  return path;
};

const runMain = (args: string[]) => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [...mainArguments, ...args],
    { cwd: projectRoot, encoding: 'utf8', timeout: TIMEOUT },
  );
  return { status, stdout, stderr };
};

const startMain = (source: string, flags: string[] = []) =>
  spawn(process.execPath, [...mainArguments, ...flags, scriptWith(source)], {
    cwd: projectRoot,
  });

describe('main: exit status and streams', () => {
  it.each([
    ['a successful program', 'print "done";', 0, 'done\n', ''],
    [
      'a compile error',
      'print 1;\nprint ;',
      65,
      '',
      "[line 2] Error at ';': Expect expression.\n",
    ],
    [
      'a runtime error',
      'print 1;\nprint -"x";',
      70,
      '1\n',
      'Operand must be a number.\n[line 2]\n',
    ],
    [
      'a tree that is too tall',
      `print 1${' + 1'.repeat(20_000)};`,
      65,
      '',
      "[line 1] Error at 'print': Too much nesting.\n",
    ],
  ])(
    'reports %s',
    (_, source, status, stdout, stderr) => {
      expect(runMain([scriptWith(source)])).toEqual({ status, stdout, stderr });
    },
    TIMEOUT,
  );

  it(
    'exits with 64 without a script',
    () => {
      expect(runMain([])).toEqual({
        status: 64,
        stdout: '',
        stderr: 'Usage: lox [--ast | --vm] <script>\n',
      });
    },
    TIMEOUT,
  );

  it(
    'exits with 66 when the script does not exist',
    () => {
      const path = join(directory, 'absent.lox');

      expect(runMain([path])).toEqual({
        status: 66,
        stdout: '',
        stderr: `Cannot read file '${path}'.\n`,
      });
    },
    TIMEOUT,
  );
});

describe('main: --vm', () => {
  it.each([
    ['a successful program', 'print "fast";', 0, 'fast\n', ''],
    [
      'a runtime error',
      'print 2;\nprint -"y";',
      70,
      '2\n',
      'Operand must be a number.\n[line 2]\n',
    ],
    [
      'a limit of the bytecode',
      `print ${Array.from({ length: 300 }, (_, index) => index + 1).join(' + ')};`,
      65,
      '',
      "[line 1] Error at '257': Too many constants in one chunk.\n",
    ],
  ])(
    'reports %s',
    (_, source, status, stdout, stderr) => {
      expect(runMain(['--vm', scriptWith(source)])).toEqual({
        status,
        stdout,
        stderr,
      });
    },
    TIMEOUT,
  );

  it(
    'keeps writing output while the program runs',
    async () => {
      const wanted = 16 * 1024 * 1024;
      const child = startMain(ENDLESS_OUTPUT, ['--vm']);

      let received = 0;
      for await (const chunk of child.stdout) {
        received += (chunk as Buffer).length;
        if (received >= wanted) {
          break;
        }
      }
      child.kill();

      expect(received).toBeGreaterThanOrEqual(wanted);
    },
    TIMEOUT,
  );
});

describe('main: --ast', () => {
  it.each([
    [
      'one line for every statement',
      'print "left\nright";\nprint "x\\y";',
      0,
      '(print "left\\nright")\n(print "x\\\\y")\n',
      '',
    ],
    [
      'a syntax error',
      'print (1;',
      65,
      '',
      "[line 1] Error at ';': Expect ')' after expression.\n",
    ],
  ])(
    'reports %s',
    (_, source, status, stdout, stderr) => {
      expect(runMain(['--ast', scriptWith(source)])).toEqual({
        status,
        stdout,
        stderr,
      });
    },
    TIMEOUT,
  );
});

describe.skipIf(process.platform !== 'linux')('main: terminal', () => {
  it(
    'writes the output and the runtime error to it',
    () => {
      const path = scriptWith('print "привіт, термінал";\nprint -"z";');
      const command = [process.execPath, ...mainArguments, path]
        .map((part) => `'${part}'`)
        .join(' ');

      const { status, stdout } = spawnSync(
        'script',
        ['--quiet', '--return', '--command', command, '/dev/null'],
        {
          cwd: projectRoot,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: TIMEOUT,
        },
      );

      expect({ status, stdout }).toEqual({
        status: 70,
        stdout: 'привіт, термінал\r\nOperand must be a number.\r\n[line 2]\r\n',
      });
    },
    TIMEOUT,
  );
});

describe('main: output of a program that does not end', () => {
  it(
    'keeps writing output while the program runs',
    async () => {
      const wanted = 16 * 1024 * 1024;
      const child = startMain(ENDLESS_OUTPUT);

      let received = 0;
      for await (const chunk of child.stdout) {
        received += (chunk as Buffer).length;
        if (received >= wanted) {
          break;
        }
      }
      child.kill();

      expect(received).toBeGreaterThanOrEqual(wanted);
    },
    TIMEOUT,
  );

  it(
    'stops quietly when the reader closes the output',
    async () => {
      const child = startMain(ENDLESS_OUTPUT);
      let errors = '';
      child.stderr.on('data', (chunk: Buffer) => {
        errors += chunk.toString('utf8');
      });
      const closed = once(child, 'close');

      await once(child.stdout, 'data');
      child.stdout.destroy();

      const [status] = await closed;
      expect({ status, errors }).toEqual({ status: 0, errors: '' });
    },
    TIMEOUT,
  );
});

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cli, hasCode, writeAll } from '../../src/cli';

interface Outcome {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

let directory = '';
let scripts = 0;

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'lox-cli-'));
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

const runCli = (args: string[]): Outcome => {
  let stdout = '';
  let stderr = '';
  const code = cli(
    args,
    (text) => {
      stdout += text;
    },
    (text) => {
      stderr += text;
    },
  );
  return { code, stdout, stderr };
};

describe('cli', () => {
  it('prints the output of the script to stdout and exits with 0', () => {
    expect(runCli([scriptWith('print 1;\nprint "two";')])).toEqual({
      code: 0,
      stdout: '1\ntwo\n',
      stderr: '',
    });
  });

  it('prints compile errors to stderr and exits with 65', () => {
    expect(runCli([scriptWith('print ;')])).toEqual({
      code: 65,
      stdout: '',
      stderr: "[line 1] Error at ';': Expect expression.\n",
    });
  });

  it('prints a runtime error to stderr and exits with 70', () => {
    expect(runCli([scriptWith('print 1;\nprint -nil;')])).toEqual({
      code: 70,
      stdout: '1\n',
      stderr: 'Operand must be a number.\n[line 2]\n',
    });
  });

  it('prints the usage and exits with 64 without one script', () => {
    const usage = {
      code: 64,
      stdout: '',
      stderr: 'Usage: lox [--ast | --vm] <script>\n',
    };

    expect(runCli([])).toEqual(usage);
    expect(runCli([scriptWith('print 1;'), scriptWith('print 2;')])).toEqual(
      usage,
    );
  });

  it('exits with 66 when the script cannot be read', () => {
    const path = join(directory, 'missing.lox');

    expect(runCli([path])).toEqual({
      code: 66,
      stdout: '',
      stderr: `Cannot read file '${path}'.\n`,
    });
  });
});

describe('cli: output while the program runs', () => {
  it('writes each line before the program goes on', () => {
    vi.useFakeTimers({ now: 0 });
    const written: string[] = [];

    cli(
      [scriptWith('print clock();\nprint clock();')],
      (text) => {
        written.push(text);
        vi.advanceTimersByTime(3000);
      },
      () => {},
    );
    vi.useRealTimers();

    expect(written).toEqual(['0\n', '3\n']);
  });
});

const failure = (code: string): Error =>
  Object.assign(new Error(code), { code });

describe('cli: writeAll', () => {
  const writtenInPieces = (text: string, size: number): string => {
    const pieces: Uint8Array[] = [];
    writeAll((bytes) => {
      const piece = bytes.slice(0, size);
      pieces.push(piece);
      return piece.length;
    }, text);
    return Buffer.concat(pieces).toString('utf8');
  };

  it.each([1, 3, 100])(
    'writes the whole text when one call takes %i bytes',
    (size) => {
      expect(writtenInPieces('мова Lox ✓\n', size)).toBe('мова Lox ✓\n');
    },
  );

  it('does not call the writer for an empty text', () => {
    const write = vi.fn(() => 0);

    writeAll(write, '');

    expect(write).not.toHaveBeenCalled();
  });

  it('tries again when the stream is not ready', () => {
    const write = vi
      .fn((bytes: Uint8Array) => bytes.length)
      .mockImplementationOnce(() => {
        throw failure('EAGAIN');
      });

    writeAll(write, 'ready');

    expect(
      write.mock.calls.map(([bytes]) => String(Buffer.from(bytes))),
    ).toEqual(['ready', 'ready']);
  });

  it('passes on every other error of the writer', () => {
    const broken = failure('EPIPE');

    expect(() =>
      writeAll(() => {
        throw broken;
      }, 'lost'),
    ).toThrow(broken);
  });
});

describe('cli: hasCode', () => {
  it.each([
    ['an error with the code', failure('EPIPE'), true],
    ['an error with another code', failure('EAGAIN'), false],
    ['an error without a code', new Error('EPIPE'), false],
    ['a value that is not an error', { code: 'EPIPE' }, false],
    ['nothing', undefined, false],
  ])('recognizes %s', (_, error, expected) => {
    expect(hasCode(error, 'EPIPE')).toBe(expected);
  });
});

describe('cli: --vm', () => {
  const tooManyConstants = `print ${Array.from(
    { length: 300 },
    (_, index) => index + 1,
  ).join(' + ')};`;

  it('prints the output of the script and exits with 0', () => {
    expect(runCli(['--vm', scriptWith('print 8 / 2;\nprint "up";')])).toEqual({
      code: 0,
      stdout: '4\nup\n',
      stderr: '',
    });
  });

  it('prints a runtime error to stderr and exits with 70', () => {
    expect(runCli(['--vm', scriptWith('print 3;\nprint -"b";')])).toEqual({
      code: 70,
      stdout: '3\n',
      stderr: 'Operand must be a number.\n[line 2]\n',
    });
  });

  it('runs the script on the VM, with its limit of constants', () => {
    expect(runCli(['--vm', scriptWith(tooManyConstants)])).toEqual({
      code: 65,
      stdout: '',
      stderr: "[line 1] Error at '257': Too many constants in one chunk.\n",
    });
  });

  it('runs the script on the tree-walker without --vm', () => {
    expect(runCli([scriptWith(tooManyConstants)])).toEqual({
      code: 0,
      stdout: '45150\n',
      stderr: '',
    });
  });

  it('writes each line before the program goes on', () => {
    vi.useFakeTimers({ now: 0 });
    const written: string[] = [];

    cli(
      ['--vm', scriptWith('print clock();\nprint clock();')],
      (text) => {
        written.push(text);
        vi.advanceTimersByTime(4000);
      },
      () => {},
    );
    vi.useRealTimers();

    expect(written).toEqual(['0\n', '4\n']);
  });

  const script = (): string => scriptWith('print 1;');

  it.each([
    ['--vm without a script', () => ['--vm']],
    ['--vm after the script', () => [script(), '--vm']],
    ['--ast followed by --vm', () => ['--ast', '--vm', script()]],
    ['--vm followed by --ast', () => ['--vm', '--ast', script()]],
    ['--ast and --vm without a script', () => ['--ast', '--vm']],
    ['--vm and --ast without a script', () => ['--vm', '--ast']],
    ['--vm and two scripts', () => ['--vm', script(), script()]],
  ])('prints the usage and exits with 64 for %s', (_, args) => {
    expect(runCli(args())).toEqual({
      code: 64,
      stdout: '',
      stderr: 'Usage: lox [--ast | --vm] <script>\n',
    });
  });
});

describe('cli: --ast', () => {
  it('prints the syntax tree of every statement and exits with 0', () => {
    expect(
      runCli(['--ast', scriptWith('var total = 4;\nprint total;')]),
    ).toEqual({
      code: 0,
      stdout: '(var total 4)\n(print total)\n',
      stderr: '',
    });
  });

  it('does not run the program', () => {
    expect(runCli(['--ast', scriptWith('print -nil;')])).toEqual({
      code: 0,
      stdout: '(print (- nil))\n',
      stderr: '',
    });
  });

  it('prints a syntax error to stderr and exits with 65', () => {
    expect(runCli(['--ast', scriptWith('var;')])).toEqual({
      code: 65,
      stdout: '',
      stderr: "[line 1] Error at ';': Expect variable name.\n",
    });
  });

  it('prints the usage and exits with 64 for --ast after the script', () => {
    expect(runCli([scriptWith('print 1;'), '--ast'])).toEqual({
      code: 64,
      stdout: '',
      stderr: 'Usage: lox [--ast | --vm] <script>\n',
    });
  });
});

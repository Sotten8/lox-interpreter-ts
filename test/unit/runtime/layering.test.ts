import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SOURCE_ROOT = fileURLToPath(new URL('../../../src', import.meta.url));
const SHARED_FOLDERS = ['common', 'runtime'];

const FORBIDDEN_IMPORTS: [string, string[]][] = [
  ['syntax', ['resolver', 'interpreter', 'bytecode', 'compiler', 'vm']],
  ['resolver', ['interpreter', 'bytecode', 'compiler', 'vm']],
  ['interpreter', ['bytecode', 'compiler', 'vm']],
  ['bytecode', ['resolver', 'interpreter', 'compiler', 'vm']],
  ['compiler', ['resolver', 'interpreter', 'vm']],
  ['vm', ['resolver', 'interpreter', 'compiler']],
];

function filesIn(folder: string): string[] {
  const path = resolve(SOURCE_ROOT, folder);
  return readdirSync(path, { recursive: true, encoding: 'utf8' }).filter(
    (name) => name.endsWith('.ts'),
  );
}

const runtimeFiles = filesIn('runtime');

function importsOf(code: string): string[] {
  const pattern = /\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;
  return Array.from(code.matchAll(pattern), (match) => match[1] ?? '');
}

function folderOf(file: string, specifier: string): string {
  const target = relative(SOURCE_ROOT, resolve(dirname(file), specifier));
  return target.split(sep)[0] ?? '';
}

function leavesSharedCode(file: string, specifier: string): boolean {
  if (!specifier.startsWith('.')) {
    return false;
  }
  return !SHARED_FOLDERS.includes(folderOf(file, specifier));
}

function importedFolders(file: string): string[] {
  return importsOf(readFileSync(file, 'utf8'))
    .filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => folderOf(file, specifier));
}

describe('layers: src/runtime', () => {
  it('finds the shared runtime modules', () => {
    expect(runtimeFiles).toEqual(
      expect.arrayContaining(['natives.ts', 'operators.ts', 'values.ts']),
    );
  });

  it.each(runtimeFiles)('%s imports only shared code', (name) => {
    const file = resolve(SOURCE_ROOT, 'runtime', name);
    const forbidden = importsOf(readFileSync(file, 'utf8')).filter(
      (specifier) => leavesSharedCode(file, specifier),
    );
    expect(forbidden).toEqual([]);
  });
});

describe.each(FORBIDDEN_IMPORTS)('layers: src/%s', (folder, forbidden) => {
  it.each(forbidden)('does not import from %s', (other) => {
    const files = filesIn(folder);
    const offenders = files.filter((name) =>
      importedFolders(resolve(SOURCE_ROOT, folder, name)).includes(other),
    );

    expect(files).not.toEqual([]);
    expect(offenders).toEqual([]);
  });
});

describe('layers: reading imports', () => {
  it.each([
    ["import { a } from './a';", './a'],
    ["import type { B } from '../interpreter/b';", '../interpreter/b'],
    ["import {\n  c,\n} from './c';", './c'],
    ["export * from './d';", './d'],
    ["import './e';", './e'],
    ["const f = await import('./f');", './f'],
    ['type G = import("./g").G;', './g'],
  ])('finds the module in %j', (code, specifier) => {
    expect(importsOf(code)).toEqual([specifier]);
  });

  it('finds every import of a file', () => {
    expect(importsOf("import './a';\nimport { b } from './b';")).toEqual([
      './a',
      './b',
    ]);
  });
});

describe('layers: shared code', () => {
  const file = resolve(SOURCE_ROOT, 'runtime', 'values.ts');

  it.each(['./natives', '../common/errors', 'node:util'])(
    'allows %s',
    (specifier) => {
      expect(leavesSharedCode(file, specifier)).toBe(false);
    },
  );

  it.each([
    '../interpreter/callable',
    '../vm/vm',
    '../compiler/compiler',
    '../run',
  ])('forbids %s', (specifier) => {
    expect(leavesSharedCode(file, specifier)).toBe(true);
  });
});

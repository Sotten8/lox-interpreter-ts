import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SOURCE_ROOT = fileURLToPath(new URL('../../../src', import.meta.url));
const SHARED_FOLDERS = ['common', 'runtime'];

const runtimeFiles = readdirSync(resolve(SOURCE_ROOT, 'runtime'), {
  recursive: true,
  encoding: 'utf8',
}).filter((name) => name.endsWith('.ts'));

function importsOf(code: string): string[] {
  const pattern = /\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;
  return Array.from(code.matchAll(pattern), (match) => match[1] ?? '');
}

function leavesSharedCode(file: string, specifier: string): boolean {
  if (!specifier.startsWith('.')) {
    return false;
  }
  const target = relative(SOURCE_ROOT, resolve(dirname(file), specifier));
  return !SHARED_FOLDERS.includes(target.split(sep)[0] ?? '');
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

import type { Backend } from '../../src/run';

export type SkipList = ReadonlyMap<string, string>;

const OUTSIDE_THE_LANGUAGE: readonly (readonly [string, string])[] = [
  ['benchmark', 'benchmarks print timings and are not tests'],
  ['scanning', 'needs the token dump mode (not in MVP)'],
  ['expressions', 'needs the AST dump and bare expression modes (not in MVP)'],
];

const BYTECODE_LIMIT =
  'limit of the bytecode compiler, the tree-walker has none';

export const SKIPPED: Readonly<Record<Backend, SkipList>> = {
  tree: new Map([
    ...OUTSIDE_THE_LANGUAGE,
    ['limit/loop_too_large.lox', BYTECODE_LIMIT],
    ['limit/no_reuse_constants.lox', BYTECODE_LIMIT],
    ['limit/too_many_constants.lox', BYTECODE_LIMIT],
    ['limit/too_many_locals.lox', BYTECODE_LIMIT],
    ['limit/too_many_upvalues.lox', BYTECODE_LIMIT],
  ]),
  vm: new Map(OUTSIDE_THE_LANGUAGE),
};

export function matchesEntry(path: string, entry: string): boolean {
  return path === entry || path.startsWith(`${entry}/`);
}

export function skipReason(
  path: string,
  entries: SkipList,
): string | undefined {
  for (const [entry, reason] of entries) {
    if (matchesEntry(path, entry)) {
      return reason;
    }
  }
  return undefined;
}

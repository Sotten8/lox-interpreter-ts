import { describe, expect, it } from 'vitest';
import { BACKENDS } from '../../src/run';
import { SKIPPED, skipReason } from './skip';

describe('skipReason', () => {
  const entries = new Map([
    ['block', 'directory reason'],
    ['variable/use.lox', 'file reason'],
  ]);

  it.each(['block/a.lox', 'block/deeper/b.lox'])(
    'matches a directory entry to the file %s under it',
    (file) => {
      expect(skipReason(file, entries)).toBe('directory reason');
    },
  );

  it('matches a file entry to that file', () => {
    expect(skipReason('variable/use.lox', entries)).toBe('file reason');
  });

  it('does not match a file entry to another file of its directory', () => {
    expect(skipReason('variable/other.lox', entries)).toBeUndefined();
  });

  it.each([
    ['a longer name', 'blocks/a.lox'],
    ['a file with the name of the directory', 'block.lox'],
    ['a nested directory of that name', 'other/block/a.lox'],
  ])('does not match %s', (_, file) => {
    expect(skipReason(file, entries)).toBeUndefined();
  });

  it.each(BACKENDS)('gives a reason for every entry of the %s list', (name) => {
    for (const [entry, reason] of SKIPPED[name]) {
      expect(reason.trim(), entry).not.toBe('');
    }
  });

  it('skips nothing on the VM that the tree-walker runs', () => {
    const onlyOnTheVm = [...SKIPPED.vm.keys()].filter(
      (entry) => !SKIPPED.tree.has(entry),
    );

    expect(onlyOnTheVm).toEqual([]);
  });

  it('runs the limit files on the VM', () => {
    expect(
      skipReason('limit/too_many_constants.lox', SKIPPED.vm),
    ).toBeUndefined();
  });
});

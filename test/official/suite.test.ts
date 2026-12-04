import { describe, expect, it } from 'vitest';
import { BACKENDS } from '../../src/run';
import { listSuiteFiles, runSuiteFile, SUITE_DIRECTORY } from './runner';
import { matchesEntry, SKIPPED, skipReason } from './skip';

const files = listSuiteFiles();

describe.each(BACKENDS)('official suite on %s', (backend) => {
  for (const path of files) {
    const reason = skipReason(path, SKIPPED[backend]);
    if (reason === undefined) {
      it(path, () => {
        expect(runSuiteFile(path, SUITE_DIRECTORY, backend).mismatches).toEqual(
          [],
        );
      });
    } else {
      it.skip(`${path} (${reason})`, () => {});
    }
  }
});

describe.each(BACKENDS)('official suite: skip list of %s', (backend) => {
  const entries = SKIPPED[backend];

  it('has only entries that match a file', () => {
    const unused = [...entries.keys()].filter(
      (entry) => !files.some((path) => matchesEntry(path, entry)),
    );

    expect(unused).toEqual([]);
  });

  it('has only files that still fail', () => {
    const passing = files.filter(
      (path) =>
        skipReason(path, entries) !== undefined &&
        !path.startsWith('benchmark/') &&
        runSuiteFile(path, SUITE_DIRECTORY, backend).verdict !== 'failed',
    );

    expect(passing).toEqual([]);
  });
});

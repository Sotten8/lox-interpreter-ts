import fc from 'fast-check';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolve, type ResolvedExpr } from '../../src/resolver/resolver';
import { parse } from '../../src/syntax/parser';
import { scan } from '../../src/syntax/scanner';
import { usesIn } from '../support/uses';
import { program } from './programs';

const TIMEOUT = 60000;
const SUITE = join(import.meta.dirname, '..', 'official', 'suite');

const check = (source: string) => {
  const scanned = scan(source);
  const parsed = parse(scanned.tokens);
  const resolved = resolve(parsed.statements);
  const uses = usesIn(parsed.statements);
  return {
    valid:
      scanned.errors.length + parsed.errors.length + resolved.errors.length ===
      0,
    uses: uses.length,
    missing: uses.filter((use) => !resolved.bindings.has(use as ResolvedExpr)),
  };
};

describe('the resolver records every use of a name', () => {
  it(
    'in generated programs',
    () => {
      fc.assert(
        fc.property(program, (source) => {
          const { valid, missing } = check(source);

          expect(valid).toBe(true);
          expect(missing).toEqual([]);
        }),
        { numRuns: 300 },
      );
    },
    TIMEOUT,
  );

  it(
    'in the valid files of the official suite',
    () => {
      const files = readdirSync(SUITE, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.lox'))
        .map((name) => ({
          name,
          ...check(readFileSync(join(SUITE, name), 'utf8')),
        }))
        .filter((file) => file.valid);

      expect(files.length).toBeGreaterThan(150);
      expect(
        files.reduce((total, file) => total + file.uses, 0),
      ).toBeGreaterThan(500);
      expect(
        files
          .filter((file) => file.missing.length > 0)
          .map((file) => file.name),
      ).toEqual([]);
    },
    TIMEOUT,
  );
});

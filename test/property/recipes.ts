import fc from 'fast-check';

export interface ExprRecipe {
  readonly form: number;
  readonly pick: number;
  readonly newLine: boolean;
  readonly operands: readonly ExprRecipe[];
}

export interface StmtRecipe {
  readonly form: number;
  readonly pick: number;
  readonly first: ExprRecipe;
  readonly second: ExprRecipe;
  readonly body: readonly StmtRecipe[];
}

export const recipes = fc.letrec<{ expr: ExprRecipe; stmt: StmtRecipe }>(
  (tie) => ({
    expr: fc.record({
      form: fc.nat(7),
      pick: fc.nat(999),
      newLine: fc.boolean(),
      operands: fc.oneof(
        { depthSize: 'small', withCrossShrink: true },
        fc.constant([]),
        fc.array(tie('expr'), { minLength: 2, maxLength: 2, size: 'max' }),
      ),
    }),
    stmt: fc.record({
      form: fc.nat(11),
      pick: fc.nat(999),
      first: tie('expr'),
      second: tie('expr'),
      body: fc.oneof(
        { depthSize: 'small', withCrossShrink: true },
        fc.constant([]),
        fc.array(tie('stmt'), { minLength: 1, maxLength: 3, size: 'max' }),
      ),
    }),
  }),
);

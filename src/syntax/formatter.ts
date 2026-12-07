import { assertNever } from '../common/assert-never';
import type { Expr, FunctionStmt, LiteralValue, Stmt } from './ast';

const INDENT = '  ';

const OVERFLOWING_NUMBER = `1${'0'.repeat(309)}`;

function formatNumber(value: number): string {
  if (value === Infinity) {
    return OVERFLOWING_NUMBER;
  }
  const text = String(value);
  if (!text.includes('e')) {
    return text;
  }
  if (value >= 1) {
    return BigInt(value).toString();
  }
  const [digits = '', exponent] = text.split('e-');
  return `0.${'0'.repeat(Number(exponent) - 1)}${digits.replace('.', '')}`;
}

function formatLiteral(value: LiteralValue): string {
  if (value === null) {
    return 'nil';
  }
  if (typeof value === 'string') {
    return `"${value}"`;
  }
  return typeof value === 'number' ? formatNumber(value) : String(value);
}

function formatExpr(expr: Expr): string {
  switch (expr.kind) {
    case 'literal':
      return formatLiteral(expr.value);
    case 'grouping':
      return `(${formatExpr(expr.expression)})`;
    case 'unary':
      return `${expr.operator.lexeme}${formatExpr(expr.right)}`;
    case 'binary':
    case 'logical':
      return `${formatExpr(expr.left)} ${expr.operator.lexeme} ${formatExpr(expr.right)}`;
    case 'variable':
      return expr.name.lexeme;
    case 'assign':
      return `${expr.name.lexeme} = ${formatExpr(expr.value)}`;
    case 'call':
      return `${formatExpr(expr.callee)}(${expr.args.map(formatExpr).join(', ')})`;
    case 'get':
      return `${formatExpr(expr.object)}.${expr.name.lexeme}`;
    case 'set':
      return `${formatExpr(expr.object)}.${expr.name.lexeme} = ${formatExpr(expr.value)}`;
    case 'this':
      return 'this';
    case 'super':
      return `super.${expr.method.lexeme}`;
    // Stryker disable next-line ConditionalExpression: the switch is exhaustive
    /* v8 ignore next -- the switch is exhaustive */
    default:
      return assertNever(expr);
  }
}

function braces<T>(
  items: readonly T[],
  indent: string,
  formatItem: (item: T, inner: string) => string,
): string {
  if (items.length === 0) {
    return '{}';
  }
  const inner = indent + INDENT;
  const lines = items.map((item) => inner + formatItem(item, inner));
  return `{\n${lines.join('\n')}\n${indent}}`;
}

function formatFunction(stmt: FunctionStmt, indent: string): string {
  const params = stmt.params.map((param) => param.lexeme).join(', ');
  const body = braces(stmt.body, indent, formatStmt);
  return `${stmt.name.lexeme}(${params}) ${body}`;
}

function formatStmt(stmt: Stmt, indent: string): string {
  switch (stmt.kind) {
    case 'expression':
      return `${formatExpr(stmt.expression)};`;
    case 'print':
      return `print ${formatExpr(stmt.expression)};`;
    case 'var':
      return stmt.initializer === null
        ? `var ${stmt.name.lexeme};`
        : `var ${stmt.name.lexeme} = ${formatExpr(stmt.initializer)};`;
    case 'block':
      return braces(stmt.statements, indent, formatStmt);
    case 'if': {
      const head = `if (${formatExpr(stmt.condition)}) ${formatStmt(stmt.thenBranch, indent)}`;
      return stmt.elseBranch === null
        ? head
        : `${head} else ${formatStmt(stmt.elseBranch, indent)}`;
    }
    case 'while':
      return `while (${formatExpr(stmt.condition)}) ${formatStmt(stmt.body, indent)}`;
    case 'function':
      return `fun ${formatFunction(stmt, indent)}`;
    case 'return':
      return stmt.value === null
        ? 'return;'
        : `return ${formatExpr(stmt.value)};`;
    case 'class': {
      const heir =
        stmt.superclass === null ? '' : ` < ${stmt.superclass.name.lexeme}`;
      const methods = braces(stmt.methods, indent, formatFunction);
      return `class ${stmt.name.lexeme}${heir} ${methods}`;
    }
    // Stryker disable next-line ConditionalExpression: the switch is exhaustive
    /* v8 ignore next -- the switch is exhaustive */
    default:
      return assertNever(stmt);
  }
}

export function format(statements: readonly Stmt[]): string {
  return statements.map((stmt) => formatStmt(stmt, '')).join('\n');
}

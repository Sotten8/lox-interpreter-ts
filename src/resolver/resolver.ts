import type {
  AssignExpr,
  Expr,
  FunctionStmt,
  Stmt,
  SuperExpr,
  ThisExpr,
  VariableExpr,
} from '../syntax/ast';
import type { Token } from '../syntax/token';
import { INIT_NAME, SUPER_NAME, THIS_NAME } from '../syntax/reserved-names';
import { compileErrorAt, type CompileError } from '../common/errors';
import { assertNever } from '../common/assert-never';

export type ResolvedExpr = VariableExpr | AssignExpr | ThisExpr | SuperExpr;

/**
 * How many scopes up a variable is declared: 0 is the current scope, 1 is the
 * one around it, and so on. This only works if every scope the resolver opens
 * matches one Environment that the interpreter creates at the same point.
 */
export type ScopeDistance = number;

export type Binding = ScopeDistance | 'global';

export type Bindings = ReadonlyMap<ResolvedExpr, Binding>;

export interface ResolveResult {
  readonly bindings: Bindings;
  readonly errors: readonly CompileError[];
}

type FunctionType = 'none' | 'function' | 'initializer';

/** 'class' is a class without a superclass: `this` is allowed, `super` is not. */
type ClassType = 'none' | 'class' | 'subclass';

export function resolve(statements: readonly Stmt[]): ResolveResult {
  const resolver = new Resolver();
  resolver.resolveStatements(statements);
  return { bindings: resolver.bindings, errors: resolver.errors };
}

class Resolver {
  readonly bindings = new Map<ResolvedExpr, Binding>();
  readonly errors: CompileError[] = [];
  private readonly scopes: Set<string>[] = [];
  private initializing: string | null = null;
  private currentFunction: FunctionType = 'none';
  private currentClass: ClassType = 'none';

  resolveStatements(statements: readonly Stmt[]): void {
    for (const statement of statements) {
      this.resolveStatement(statement);
    }
  }

  private resolveStatement(stmt: Stmt): void {
    switch (stmt.kind) {
      case 'expression':
      case 'print':
        this.resolveExpression(stmt.expression);
        return;
      case 'var':
        this.declare(stmt.name);
        if (stmt.initializer !== null) {
          this.initializing = stmt.name.lexeme;
          this.resolveExpression(stmt.initializer);
          this.initializing = null;
        }
        return;
      case 'block':
        this.beginScope();
        this.resolveStatements(stmt.statements);
        this.endScope();
        return;
      case 'if':
        this.resolveExpression(stmt.condition);
        this.resolveStatement(stmt.thenBranch);
        if (stmt.elseBranch !== null) {
          this.resolveStatement(stmt.elseBranch);
        }
        return;
      case 'while':
        this.resolveExpression(stmt.condition);
        this.resolveStatement(stmt.body);
        return;
      case 'function':
        this.declare(stmt.name);
        this.resolveFunction(stmt, 'function');
        return;
      case 'class': {
        const enclosingClass = this.currentClass;
        this.currentClass = 'class';
        this.declare(stmt.name);
        if (stmt.superclass !== null) {
          this.currentClass = 'subclass';
          if (stmt.superclass.name.lexeme === stmt.name.lexeme) {
            this.report(
              stmt.superclass.name,
              "A class can't inherit from itself.",
            );
          }
          this.resolveExpression(stmt.superclass);
          this.beginScope().add(SUPER_NAME);
        }
        this.beginScope().add(THIS_NAME);
        for (const method of stmt.methods) {
          this.resolveFunction(
            method,
            method.name.lexeme === INIT_NAME ? 'initializer' : 'function',
          );
        }
        this.endScope();
        if (stmt.superclass !== null) {
          this.endScope();
        }
        this.currentClass = enclosingClass;
        return;
      }
      case 'return':
        if (this.currentFunction === 'none') {
          this.report(stmt.keyword, "Can't return from top-level code.");
        }
        if (stmt.value !== null) {
          if (this.currentFunction === 'initializer') {
            this.report(
              stmt.keyword,
              "Can't return a value from an initializer.",
            );
          }
          this.resolveExpression(stmt.value);
        }
        return;
      // Stryker disable next-line ConditionalExpression: the switch is exhaustive
      /* v8 ignore next -- the switch is exhaustive */
      default:
        return assertNever(stmt);
    }
  }

  private resolveExpression(expr: Expr): void {
    switch (expr.kind) {
      case 'literal':
        return;
      case 'grouping':
        this.resolveExpression(expr.expression);
        return;
      case 'unary':
        this.resolveExpression(expr.right);
        return;
      case 'binary':
      case 'logical':
        this.resolveExpression(expr.left);
        this.resolveExpression(expr.right);
        return;
      case 'variable':
        if (this.scopes.length > 0 && expr.name.lexeme === this.initializing) {
          this.report(
            expr.name,
            "Can't read local variable in its own initializer.",
          );
        }
        this.resolveLocal(expr, expr.name.lexeme);
        return;
      case 'assign':
        this.resolveExpression(expr.value);
        this.resolveLocal(expr, expr.name.lexeme);
        return;
      case 'call':
        this.resolveExpression(expr.callee);
        for (const argument of expr.args) {
          this.resolveExpression(argument);
        }
        return;
      case 'get':
        this.resolveExpression(expr.object);
        return;
      case 'set':
        this.resolveExpression(expr.value);
        this.resolveExpression(expr.object);
        return;
      case 'this':
        if (this.currentClass === 'none') {
          this.report(expr.keyword, "Can't use 'this' outside of a class.");
          return;
        }
        this.resolveLocal(expr, THIS_NAME);
        return;
      case 'super':
        if (this.currentClass === 'none') {
          this.report(expr.keyword, "Can't use 'super' outside of a class.");
        } else if (this.currentClass !== 'subclass') {
          this.report(
            expr.keyword,
            "Can't use 'super' in a class with no superclass.",
          );
        }
        this.resolveLocal(expr, SUPER_NAME);
        return;
      // Stryker disable next-line ConditionalExpression: the switch is exhaustive
      /* v8 ignore next -- the switch is exhaustive */
      default:
        return assertNever(expr);
    }
  }

  private resolveFunction(stmt: FunctionStmt, type: FunctionType): void {
    const enclosingFunction = this.currentFunction;
    this.currentFunction = type;
    this.beginScope();
    for (const param of stmt.params) {
      this.declare(param);
    }
    this.resolveStatements(stmt.body);
    this.endScope();
    this.currentFunction = enclosingFunction;
  }

  private beginScope(): Set<string> {
    const scope = new Set<string>();
    this.scopes.push(scope);
    return scope;
  }

  private endScope(): void {
    this.scopes.pop();
  }

  private declare(name: Token): void {
    const scope = this.scopes.at(-1);
    if (scope === undefined) {
      return;
    }
    if (scope.has(name.lexeme)) {
      this.report(name, 'Already a variable with this name in this scope.');
    }
    scope.add(name.lexeme);
  }

  private report(token: Token, message: string): void {
    this.errors.push(compileErrorAt(token, message));
  }

  private resolveLocal(expr: ResolvedExpr, name: string): void {
    for (const [distance, scope] of [...this.scopes].reverse().entries()) {
      if (scope.has(name)) {
        this.bindings.set(expr, distance);
        return;
      }
    }
    this.bindings.set(expr, 'global');
  }
}

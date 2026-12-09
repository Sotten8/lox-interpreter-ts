import type {
  AssignExpr,
  Expr,
  UnaryExpr,
  BinaryExpr,
  CallExpr,
  GetExpr,
  LogicalExpr,
  SetExpr,
  Stmt,
  SuperExpr,
  ThisExpr,
  VariableExpr,
} from '../syntax/ast';
import type {
  Binding,
  Bindings,
  ResolvedExpr,
  ScopeDistance,
} from '../resolver/resolver';
import type { Token } from '../syntax/token';
import { INIT_NAME, SUPER_NAME, THIS_NAME } from '../syntax/reserved-names';
import { isEqual, isTruthy, stringify, type LoxValue } from '../runtime/values';
import { NATIVE_FUNCTIONS } from '../runtime/natives';
import type { Output } from '../runtime/output';
import {
  add,
  divide,
  greater,
  greaterEqual,
  less,
  lessEqual,
  multiply,
  negate,
  subtract,
} from '../runtime/operators';
import {
  RuntimeError,
  notCallable,
  onlyInstancesHaveFields,
  onlyInstancesHaveProperties,
  stackOverflow,
  superclassMustBeClass,
  undefinedProperty,
  wrongArity,
} from '../common/errors';
import { DEFAULT_MAX_CALL_DEPTH } from '../runtime/limits';
import { assertNever } from '../common/assert-never';
import { Environment } from './environment';
import {
  LoxCallable,
  LoxFunction,
  NativeFunction,
  ReturnSignal,
} from './callable';
import { LoxClass, LoxInstance } from './lox-class';

class OutputFailure {
  readonly cause: unknown;

  constructor(cause: unknown) {
    this.cause = cause;
  }
}

export class Interpreter {
  private readonly output: Output;
  private readonly maxCallDepth: number;
  private readonly globals = new Environment();
  private environment = this.globals;
  private readonly bindings = new Map<ResolvedExpr, Binding>();
  private callDepth = 0;

  constructor(output: Output, maxCallDepth: number = DEFAULT_MAX_CALL_DEPTH) {
    this.output = output;
    this.maxCallDepth = maxCallDepth;
    for (const native of NATIVE_FUNCTIONS) {
      this.globals.define(
        native.name,
        new NativeFunction(native.arity, native.implementation),
      );
    }
  }

  interpret(
    statements: readonly Stmt[],
    bindings: Bindings,
  ): RuntimeError | null {
    for (const [expr, binding] of bindings) {
      this.bindings.set(expr, binding);
    }
    try {
      for (const statement of statements) {
        this.execute(statement);
      }
      return null;
    } catch (error) {
      if (error instanceof RuntimeError) {
        return error;
      }
      if (error instanceof OutputFailure) {
        throw error.cause;
      }
      throw error;
    }
  }

  private execute(stmt: Stmt): void {
    switch (stmt.kind) {
      case 'expression':
        this.evaluate(stmt.expression);
        return;
      case 'print':
        this.print(stringify(this.evaluate(stmt.expression)));
        return;
      case 'var': {
        const value =
          stmt.initializer === null ? null : this.evaluate(stmt.initializer);
        this.environment.define(stmt.name.lexeme, value);
        return;
      }
      case 'block':
        this.executeBlock(stmt.statements, new Environment(this.environment));
        return;
      case 'if':
        if (isTruthy(this.evaluate(stmt.condition))) {
          this.execute(stmt.thenBranch);
        } else if (stmt.elseBranch !== null) {
          this.execute(stmt.elseBranch);
        }
        return;
      case 'while':
        while (isTruthy(this.evaluate(stmt.condition))) {
          this.execute(stmt.body);
        }
        return;
      case 'function':
        this.environment.define(
          stmt.name.lexeme,
          new LoxFunction(stmt, this.environment),
        );
        return;
      case 'class': {
        let superclass: LoxClass | null = null;
        if (stmt.superclass !== null) {
          const value = this.evaluate(stmt.superclass);
          if (!(value instanceof LoxClass)) {
            throw superclassMustBeClass(stmt.superclass.name.line);
          }
          superclass = value;
        }
        let closure = this.environment;
        if (superclass !== null) {
          closure = new Environment(this.environment);
          closure.define(SUPER_NAME, superclass);
        }
        const methods = new Map<string, LoxFunction>();
        for (const method of stmt.methods) {
          methods.set(
            method.name.lexeme,
            new LoxFunction(method, closure, method.name.lexeme === INIT_NAME),
          );
        }
        this.environment.define(
          stmt.name.lexeme,
          new LoxClass(stmt.name.lexeme, methods, superclass),
        );
        return;
      }
      case 'return':
        throw new ReturnSignal(
          stmt.value === null ? null : this.evaluate(stmt.value),
        );
      // Stryker disable next-line ConditionalExpression: the switch is exhaustive
      /* v8 ignore next -- the switch is exhaustive */
      default:
        return assertNever(stmt);
    }
  }

  private print(text: string): void {
    try {
      this.output(text);
    } catch (error) {
      throw new OutputFailure(error);
    }
  }

  withFrame<T>(line: number, body: () => T): T {
    if (this.callDepth >= this.maxCallDepth) {
      throw stackOverflow(line);
    }
    this.callDepth++;
    try {
      return body();
    } catch (error) {
      if (error instanceof RangeError) {
        throw stackOverflow(line);
      }
      throw error;
    } finally {
      this.callDepth--;
    }
  }

  executeBlock(statements: readonly Stmt[], environment: Environment): void {
    const previous = this.environment;
    try {
      this.environment = environment;
      for (const statement of statements) {
        this.execute(statement);
      }
    } finally {
      this.environment = previous;
    }
  }

  private evaluate(expr: Expr): LoxValue {
    switch (expr.kind) {
      case 'literal':
        return expr.value;
      case 'grouping':
        return this.evaluate(expr.expression);
      case 'unary':
        return this.evaluateUnary(expr);
      case 'binary':
        return this.evaluateBinary(expr);
      case 'logical':
        return this.evaluateLogical(expr);
      case 'variable':
        return this.lookUpVariable(expr.name, expr);
      case 'assign':
        return this.evaluateAssign(expr);
      case 'call':
        return this.evaluateCall(expr);
      case 'get':
        return this.evaluateGet(expr);
      case 'set':
        return this.evaluateSet(expr);
      case 'this':
        return this.evaluateThis(expr);
      case 'super':
        return this.evaluateSuper(expr);
      // Stryker disable next-line ConditionalExpression: the switch is exhaustive
      /* v8 ignore next -- the switch is exhaustive */
      default:
        return assertNever(expr);
    }
  }

  private evaluateThis(expr: ThisExpr): LoxValue {
    return this.environment.getAt(this.distanceOf(expr), THIS_NAME);
  }

  private evaluateSuper(expr: SuperExpr): LoxValue {
    const distance = this.distanceOf(expr);
    const superclass = this.environment.getAt(distance, SUPER_NAME);
    if (!(superclass instanceof LoxClass)) {
      throw new Error("Internal error: 'super' does not hold a class.");
    }
    // bind() puts 'this' one environment inside the one that holds 'super'
    const object = this.environment.getAt(distance - 1, THIS_NAME);
    if (!(object instanceof LoxInstance)) {
      throw new Error("Internal error: 'this' does not hold an instance.");
    }
    const method = superclass.findMethod(expr.method.lexeme);
    if (method === undefined) {
      throw undefinedProperty(expr.method.line, expr.method.lexeme);
    }
    return method.bind(object);
  }

  private evaluateGet(expr: GetExpr): LoxValue {
    const object = this.evaluate(expr.object);
    if (!(object instanceof LoxInstance)) {
      throw onlyInstancesHaveProperties(expr.name.line);
    }
    return object.get(expr.name);
  }

  private evaluateSet(expr: SetExpr): LoxValue {
    const object = this.evaluate(expr.object);
    if (!(object instanceof LoxInstance)) {
      throw onlyInstancesHaveFields(expr.name.line);
    }
    const value = this.evaluate(expr.value);
    object.set(expr.name, value);
    return value;
  }

  private distanceOf(expr: ThisExpr | SuperExpr): ScopeDistance {
    const distance = this.bindings.get(expr);
    if (typeof distance !== 'number') {
      throw new Error(
        `Resolver bug: '${expr.keyword.lexeme}' is not resolved.`,
      );
    }
    return distance;
  }

  private bindingOf(expr: VariableExpr | AssignExpr): Binding {
    const binding = this.bindings.get(expr);
    if (binding === undefined) {
      throw new Error(`Resolver bug: '${expr.name.lexeme}' is not resolved.`);
    }
    return binding;
  }

  private lookUpVariable(name: Token, expr: VariableExpr): LoxValue {
    const binding = this.bindingOf(expr);
    if (binding === 'global') {
      return this.globals.get(name);
    }
    return this.environment.getAt(binding, name.lexeme);
  }

  private evaluateAssign(expr: AssignExpr): LoxValue {
    const value = this.evaluate(expr.value);
    const binding = this.bindingOf(expr);
    if (binding === 'global') {
      this.globals.assign(expr.name, value);
    } else {
      this.environment.assignAt(binding, expr.name.lexeme, value);
    }
    return value;
  }

  private evaluateCall(expr: CallExpr): LoxValue {
    const callee = this.evaluate(expr.callee);
    const args = expr.args.map((argument) => this.evaluate(argument));
    if (!(callee instanceof LoxCallable)) {
      throw notCallable(expr.paren.line);
    }
    if (args.length !== callee.arity) {
      throw wrongArity(expr.paren.line, callee.arity, args.length);
    }
    return callee.call(this, args, expr.paren.line);
  }

  private evaluateUnary(expr: UnaryExpr): LoxValue {
    const right = this.evaluate(expr.right);
    const { type, line } = expr.operator;
    switch (type) {
      case 'MINUS':
        return negate(right, line);
      case 'BANG':
        return !isTruthy(right);
      // Stryker disable next-line ConditionalExpression: the switch is exhaustive
      /* v8 ignore next -- the switch is exhaustive */
      default:
        return assertNever(type);
    }
  }

  private evaluateLogical(expr: LogicalExpr): LoxValue {
    const left = this.evaluate(expr.left);
    const { type } = expr.operator;
    switch (type) {
      case 'OR':
        return isTruthy(left) ? left : this.evaluate(expr.right);
      case 'AND':
        return isTruthy(left) ? this.evaluate(expr.right) : left;
      // Stryker disable next-line ConditionalExpression: the switch is exhaustive
      /* v8 ignore next -- the switch is exhaustive */
      default:
        return assertNever(type);
    }
  }

  private evaluateBinary(expr: BinaryExpr): LoxValue {
    const left = this.evaluate(expr.left);
    const right = this.evaluate(expr.right);
    const { type, line } = expr.operator;
    switch (type) {
      case 'PLUS':
        return add(left, right, line);
      case 'MINUS':
        return subtract(left, right, line);
      case 'STAR':
        return multiply(left, right, line);
      case 'SLASH':
        return divide(left, right, line);
      case 'GREATER':
        return greater(left, right, line);
      case 'GREATER_EQUAL':
        return greaterEqual(left, right, line);
      case 'LESS':
        return less(left, right, line);
      case 'LESS_EQUAL':
        return lessEqual(left, right, line);
      case 'EQUAL_EQUAL':
        return isEqual(left, right);
      case 'BANG_EQUAL':
        return !isEqual(left, right);
      // Stryker disable next-line ConditionalExpression: the switch is exhaustive
      /* v8 ignore next -- the switch is exhaustive */
      default:
        return assertNever(type);
    }
  }
}

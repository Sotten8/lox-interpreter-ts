import { Chunk, OpCode } from '../bytecode/chunk';
import type {
  BinaryOperator,
  Expr,
  LiteralValue,
  Stmt,
  UnaryOperator,
} from '../syntax/ast';

const UNARY_CODE: Readonly<Record<UnaryOperator['type'], OpCode>> = {
  BANG: OpCode.Not,
  MINUS: OpCode.Negate,
};

const BINARY_CODE: Readonly<Record<BinaryOperator['type'], readonly OpCode[]>> =
  {
    BANG_EQUAL: [OpCode.Equal, OpCode.Not],
    EQUAL_EQUAL: [OpCode.Equal],
    GREATER: [OpCode.Greater],
    GREATER_EQUAL: [OpCode.GreaterEqual],
    LESS: [OpCode.Less],
    LESS_EQUAL: [OpCode.LessEqual],
    MINUS: [OpCode.Subtract],
    PLUS: [OpCode.Add],
    SLASH: [OpCode.Divide],
    STAR: [OpCode.Multiply],
  };

export function compile(statements: readonly Stmt[]): Chunk {
  return new Compiler().compile(statements);
}

function unsupported(kind: string): Error {
  return new Error(`The VM does not support '${kind}' yet.`);
}

class Compiler {
  private readonly chunk = new Chunk();
  private line = 1;

  compile(statements: readonly Stmt[]): Chunk {
    for (const statement of statements) {
      this.statement(statement);
    }
    this.emit(OpCode.Return);
    return this.chunk;
  }

  private statement(stmt: Stmt): void {
    switch (stmt.kind) {
      case 'expression':
        this.expression(stmt.expression);
        this.emit(OpCode.Pop);
        return;
      case 'print':
        this.expression(stmt.expression);
        this.emit(OpCode.Print);
        return;
      default:
        throw unsupported(stmt.kind);
    }
  }

  private expression(expr: Expr): void {
    switch (expr.kind) {
      case 'literal':
        this.literal(expr.value);
        return;
      case 'grouping':
        this.expression(expr.expression);
        return;
      case 'unary':
        this.expression(expr.right);
        this.line = expr.operator.line;
        this.emit(UNARY_CODE[expr.operator.type]);
        return;
      case 'binary':
        this.expression(expr.left);
        this.expression(expr.right);
        this.line = expr.operator.line;
        this.emit(...BINARY_CODE[expr.operator.type]);
        return;
      default:
        throw unsupported(expr.kind);
    }
  }

  private literal(value: LiteralValue): void {
    if (value === null) {
      this.emit(OpCode.Nil);
    } else if (typeof value === 'boolean') {
      this.emit(value ? OpCode.True : OpCode.False);
    } else {
      this.emit(OpCode.Constant, this.chunk.addConstant(value));
    }
  }

  private emit(...bytes: number[]): void {
    for (const byte of bytes) {
      this.chunk.write(byte, this.line);
    }
  }
}

import type {
  BinaryOperator,
  Expr,
  FunctionStmt,
  IfStmt,
  LogicalOperator,
  Operator,
  Stmt,
  VariableExpr,
} from './ast';
import { compileErrorAt, type CompileError } from '../common/errors';
import type { Token, TokenType } from './token';
import { isTallerThan } from './tree-height';

export interface ParseResult {
  readonly statements: readonly Stmt[];
  readonly errors: readonly CompileError[];
}

class ParseError extends Error {}

class NestingError extends Error {}

export const MAX_NESTING = 100;

export const MAX_TREE_HEIGHT = 1200;

const MAX_ARGUMENTS = 255;

type OpenIfStmt = { -readonly [Key in keyof IfStmt]: IfStmt[Key] };

const STATEMENT_KEYWORDS: ReadonlySet<TokenType> = new Set<TokenType>([
  'CLASS',
  'FUN',
  'VAR',
  'FOR',
  'IF',
  'WHILE',
  'PRINT',
  'RETURN',
]);

function isOperator<Type extends TokenType>(
  token: Token,
  types: readonly Type[],
): token is Operator<Type> {
  return types.some((type) => type === token.type);
}

function binary(left: Expr, operator: BinaryOperator, right: Expr): Expr {
  return { kind: 'binary', left, operator, right };
}

function logical(left: Expr, operator: LogicalOperator, right: Expr): Expr {
  return { kind: 'logical', left, operator, right };
}

class Parser {
  private readonly tokens: readonly Token[];
  private readonly errors: CompileError[] = [];
  private current = 0;
  private nesting = 0;

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  parse(): ParseResult {
    const statements: Stmt[] = [];
    try {
      while (!this.isAtEnd()) {
        const start = this.peek();
        const statement = this.declaration();
        if (statement === null) {
          continue;
        }
        if (isTallerThan(statement, MAX_TREE_HEIGHT)) {
          this.error(start, 'Too much nesting.');
        } else {
          statements.push(statement);
        }
      }
    } catch (error) {
      if (!(error instanceof NestingError)) {
        throw error;
      }
    }
    return { statements, errors: this.errors };
  }

  private declaration(): Stmt | null {
    try {
      if (this.match('CLASS')) {
        return this.classDeclaration();
      }
      if (this.match('FUN')) {
        return this.functionDeclaration('function');
      }
      if (this.match('VAR')) {
        return this.varDeclaration();
      }
      return this.statement();
    } catch (error) {
      if (error instanceof ParseError) {
        this.synchronize();
        return null;
      }
      throw error;
    }
  }

  private classDeclaration(): Stmt {
    const name = this.consume('IDENTIFIER', 'Expect class name.');
    let superclass: VariableExpr | null = null;
    if (this.match('LESS')) {
      superclass = {
        kind: 'variable',
        name: this.consume('IDENTIFIER', 'Expect superclass name.'),
      };
    }
    this.consume('LEFT_BRACE', "Expect '{' before class body.");
    const methods: FunctionStmt[] = [];
    while (!this.check('RIGHT_BRACE') && !this.isAtEnd()) {
      methods.push(this.functionDeclaration('method'));
    }
    this.consume('RIGHT_BRACE', "Expect '}' after class body.");
    return { kind: 'class', name, superclass, methods };
  }

  private functionDeclaration(kind: 'function' | 'method'): FunctionStmt {
    const name = this.consume('IDENTIFIER', `Expect ${kind} name.`);
    this.consume('LEFT_PAREN', `Expect '(' after ${kind} name.`);
    const params = this.commaSeparated(
      () => this.consume('IDENTIFIER', 'Expect parameter name.'),
      `Can't have more than ${MAX_ARGUMENTS} parameters.`,
    );
    this.consume('RIGHT_PAREN', "Expect ')' after parameters.");
    this.consume('LEFT_BRACE', `Expect '{' before ${kind} body.`);
    const body = this.block();
    return { kind: 'function', name, params, body };
  }

  private varDeclaration(): Stmt {
    const name = this.consume('IDENTIFIER', 'Expect variable name.');
    const initializer = this.match('EQUAL') ? this.expression() : null;
    this.consume('SEMICOLON', "Expect ';' after variable declaration.");
    return { kind: 'var', name, initializer };
  }

  private statement(): Stmt {
    if (this.match('FOR')) {
      return this.forStatement();
    }
    if (this.match('IF')) {
      return this.ifStatement();
    }
    if (this.match('WHILE')) {
      return this.whileStatement();
    }
    if (this.match('PRINT')) {
      return this.printStatement();
    }
    if (this.match('RETURN')) {
      return this.returnStatement();
    }
    if (this.match('LEFT_BRACE')) {
      return { kind: 'block', statements: this.block() };
    }
    return this.expressionStatement();
  }

  private block(): Stmt[] {
    return this.nested(() => {
      const statements: Stmt[] = [];
      while (!this.check('RIGHT_BRACE') && !this.isAtEnd()) {
        const statement = this.declaration();
        if (statement !== null) {
          statements.push(statement);
        }
      }
      this.consume('RIGHT_BRACE', "Expect '}' after block.");
      return statements;
    });
  }

  private innerStatement(): Stmt {
    return this.nested(() => this.statement());
  }

  private ifStatement(): Stmt {
    const first = this.ifBranch();
    let last = first;
    while (this.match('ELSE')) {
      if (!this.match('IF')) {
        last.elseBranch = this.innerStatement();
        break;
      }
      const next = this.ifBranch();
      last.elseBranch = next;
      last = next;
    }
    return first;
  }

  private ifBranch(): OpenIfStmt {
    this.consume('LEFT_PAREN', "Expect '(' after 'if'.");
    const condition = this.expression();
    this.consume('RIGHT_PAREN', "Expect ')' after if condition.");
    const thenBranch = this.innerStatement();
    const thenEnd = this.previous();
    return { kind: 'if', condition, thenBranch, thenEnd, elseBranch: null };
  }

  private whileStatement(): Stmt {
    this.consume('LEFT_PAREN', "Expect '(' after 'while'.");
    const condition = this.expression();
    this.consume('RIGHT_PAREN', "Expect ')' after condition.");
    const body = this.innerStatement();
    const bodyEnd = this.previous();
    return { kind: 'while', condition, body, bodyEnd };
  }

  private forStatement(): Stmt {
    this.consume('LEFT_PAREN', "Expect '(' after 'for'.");

    let initializer: Stmt | null;
    if (this.match('SEMICOLON')) {
      initializer = null;
    } else if (this.match('VAR')) {
      initializer = this.varDeclaration();
    } else {
      initializer = this.expressionStatement();
    }

    let condition: Expr = { kind: 'literal', value: true, token: this.peek() };
    if (!this.check('SEMICOLON')) {
      condition = this.expression();
    }
    this.consume('SEMICOLON', "Expect ';' after loop condition.");

    let increment: Expr | null = null;
    if (!this.check('RIGHT_PAREN')) {
      increment = this.expression();
    }
    this.consume('RIGHT_PAREN', "Expect ')' after for clauses.");

    let body = this.innerStatement();
    const bodyEnd = this.previous();
    if (increment !== null) {
      body = {
        kind: 'block',
        statements: [body, { kind: 'expression', expression: increment }],
      };
    }
    body = { kind: 'while', condition, body, bodyEnd };
    if (initializer !== null) {
      body = { kind: 'block', statements: [initializer, body] };
    }
    return body;
  }

  private returnStatement(): Stmt {
    const keyword = this.previous();
    const value = this.check('SEMICOLON') ? null : this.expression();
    this.consume('SEMICOLON', "Expect ';' after return value.");
    return { kind: 'return', keyword, value };
  }

  private printStatement(): Stmt {
    const expression = this.expression();
    this.consume('SEMICOLON', "Expect ';' after value.");
    return { kind: 'print', expression };
  }

  private expressionStatement(): Stmt {
    const expression = this.expression();
    this.consume('SEMICOLON', "Expect ';' after expression.");
    return { kind: 'expression', expression };
  }

  private expression(): Expr {
    return this.assignment();
  }

  private assignment(): Expr {
    const expr = this.or();
    if (this.match('EQUAL')) {
      const equals = this.previous();
      const value = this.nested(() => this.assignment());
      if (expr.kind === 'variable') {
        return { kind: 'assign', name: expr.name, value };
      }
      if (expr.kind === 'get') {
        return { kind: 'set', object: expr.object, name: expr.name, value };
      }
      this.error(equals, 'Invalid assignment target.');
    }
    return expr;
  }

  private or(): Expr {
    return this.leftAssociative(() => this.and(), ['OR'], logical);
  }

  private and(): Expr {
    return this.leftAssociative(() => this.equality(), ['AND'], logical);
  }

  private equality(): Expr {
    return this.leftAssociative(
      () => this.comparison(),
      ['BANG_EQUAL', 'EQUAL_EQUAL'],
      binary,
    );
  }

  private comparison(): Expr {
    return this.leftAssociative(
      () => this.term(),
      ['GREATER', 'GREATER_EQUAL', 'LESS', 'LESS_EQUAL'],
      binary,
    );
  }

  private term(): Expr {
    return this.leftAssociative(() => this.factor(), ['MINUS', 'PLUS'], binary);
  }

  private factor(): Expr {
    return this.leftAssociative(() => this.unary(), ['SLASH', 'STAR'], binary);
  }

  private leftAssociative<Type extends TokenType>(
    operand: () => Expr,
    types: readonly Type[],
    node: (left: Expr, operator: Operator<Type>, right: Expr) => Expr,
  ): Expr {
    let expr = operand();
    let operator = this.peek();
    while (isOperator(operator, types)) {
      this.advance();
      expr = node(expr, operator, operand());
      operator = this.peek();
    }
    return expr;
  }

  private unary(): Expr {
    const operator = this.peek();
    if (isOperator(operator, ['BANG', 'MINUS'])) {
      this.advance();
      const right = this.nested(() => this.unary());
      return { kind: 'unary', operator, right };
    }
    return this.call();
  }

  private call(): Expr {
    let expr = this.primary();
    while (true) {
      if (this.match('LEFT_PAREN')) {
        expr = this.finishCall(expr);
      } else if (this.match('DOT')) {
        const name = this.consume(
          'IDENTIFIER',
          "Expect property name after '.'.",
        );
        expr = { kind: 'get', object: expr, name };
      } else {
        return expr;
      }
    }
  }

  private finishCall(callee: Expr): Expr {
    const args = this.commaSeparated(
      () => this.nested(() => this.expression()),
      `Can't have more than ${MAX_ARGUMENTS} arguments.`,
    );
    const paren = this.consume('RIGHT_PAREN', "Expect ')' after arguments.");
    return { kind: 'call', callee, paren, args };
  }

  private commaSeparated<T>(item: () => T, limitMessage: string): T[] {
    const items: T[] = [];
    if (!this.check('RIGHT_PAREN')) {
      do {
        if (items.length >= MAX_ARGUMENTS) {
          this.error(this.peek(), limitMessage);
        }
        items.push(item());
      } while (this.match('COMMA'));
    }
    return items;
  }

  private primary(): Expr {
    if (this.match('FALSE')) {
      const token = this.previous();
      return { kind: 'literal', value: false, token };
    }
    if (this.match('TRUE')) {
      const token = this.previous();
      return { kind: 'literal', value: true, token };
    }
    if (this.match('NIL')) {
      const token = this.previous();
      return { kind: 'literal', value: null, token };
    }
    if (this.match('NUMBER', 'STRING')) {
      const token = this.previous();
      return { kind: 'literal', value: token.literal, token };
    }
    if (this.match('SUPER')) {
      const keyword = this.previous();
      this.consume('DOT', "Expect '.' after 'super'.");
      const method = this.consume(
        'IDENTIFIER',
        'Expect superclass method name.',
      );
      return { kind: 'super', keyword, method };
    }
    if (this.match('THIS')) {
      return { kind: 'this', keyword: this.previous() };
    }
    if (this.match('IDENTIFIER')) {
      return { kind: 'variable', name: this.previous() };
    }
    if (this.match('LEFT_PAREN')) {
      const expression = this.nested(() => this.expression());
      this.consume('RIGHT_PAREN', "Expect ')' after expression.");
      return { kind: 'grouping', expression };
    }
    throw this.error(this.peek(), 'Expect expression.');
  }

  private nested<T>(parse: () => T): T {
    if (this.nesting >= MAX_NESTING) {
      this.errors.push(compileErrorAt(this.peek(), 'Too much nesting.'));
      throw new NestingError();
    }
    this.nesting++;
    try {
      return parse();
    } finally {
      this.nesting--;
    }
  }

  private match(...types: readonly TokenType[]): boolean {
    for (const type of types) {
      if (this.check(type)) {
        this.advance();
        return true;
      }
    }
    return false;
  }

  private consume(type: TokenType, message: string): Token {
    if (this.check(type)) {
      return this.advance();
    }
    throw this.error(this.peek(), message);
  }

  private check(type: TokenType): boolean {
    return !this.isAtEnd() && this.peek().type === type;
  }

  private advance(): Token {
    if (!this.isAtEnd()) {
      this.current++;
    }
    return this.previous();
  }

  private isAtEnd(): boolean {
    return this.peek().type === 'EOF';
  }

  private peek(): Token {
    // tokens end with EOF, which advance() never passes
    return this.tokens[this.current] as Token;
  }

  private previous(): Token {
    // only called after a token was consumed, so current - 1 exists
    return this.tokens[this.current - 1] as Token;
  }

  private error(token: Token, message: string): ParseError {
    this.errors.push(compileErrorAt(token, message));
    return new ParseError(message);
  }

  private synchronize(): void {
    this.advance();
    while (!this.isAtEnd()) {
      if (this.previous().type === 'SEMICOLON') {
        return;
      }
      if (STATEMENT_KEYWORDS.has(this.peek().type)) {
        return;
      }
      this.advance();
    }
  }
}

export function parse(tokens: readonly Token[]): ParseResult {
  if (tokens[tokens.length - 1]?.type !== 'EOF') {
    throw new Error('Token list must end with an EOF token.');
  }
  return new Parser(tokens).parse();
}

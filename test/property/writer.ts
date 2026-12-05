import type { ExprRecipe, StmtRecipe } from './recipes';

const TYPES = ['number', 'string', 'boolean'] as const;

type Type = (typeof TYPES)[number];

interface Variable {
  readonly name: string;
  readonly type: Type;
  readonly writable: boolean;
}

interface Callable {
  readonly name: string;
  readonly arity: number;
}

interface Scope {
  readonly isGlobal: boolean;
  readonly declared: Set<string>;
  variables: Variable[];
  callables: Callable[];
  classes: string[];
  instances: string[];
}

interface Place {
  readonly scope: Scope;
  readonly inCallable: boolean;
  readonly inLoop: boolean;
  readonly returnsNumber: boolean;
}

function globalScope(): Scope {
  return {
    isGlobal: true,
    declared: new Set(),
    variables: [],
    callables: [],
    classes: [],
    instances: [],
  };
}

function inner(scope: Scope, added: readonly Variable[] = []): Scope {
  return {
    isGlobal: false,
    declared: new Set(added.map((variable) => variable.name)),
    variables: [...hide(scope.variables, added), ...added],
    callables: [...scope.callables],
    classes: [...scope.classes],
    instances: [...scope.instances],
  };
}

function hide(
  variables: readonly Variable[],
  hidden: readonly { name: string }[],
): Variable[] {
  return variables.filter(
    (variable) => !hidden.some((other) => other.name === variable.name),
  );
}

const chosen = <T>(items: readonly T[], pick: number): T | undefined =>
  items[pick % items.length];

const LITERALS: Record<Type, readonly string[]> = {
  number: ['1', '0', '2', '7', '0.5', '3.25', '1000000000000000000000', '-0'],
  string: ['"a"', '""', '"oak"', '"two\nlines"'],
  boolean: ['true', 'false', 'nil'],
};

class Writer {
  private names = 0;

  statements(recipes: readonly StmtRecipe[], place: Place): string {
    return recipes.map((recipe) => this.statement(recipe, place)).join('\n');
  }

  private fresh(prefix: string): string {
    this.names += 1;
    return `${prefix}_${this.names}`;
  }

  private expression(type: Type, recipe: ExprRecipe, place: Place): string {
    const [left, right] = recipe.operands;
    if (left === undefined || right === undefined) {
      return this.leaf(type, recipe, place);
    }
    const gap = recipe.newLine ? '\n' : ' ';
    const join = (operator: string, operands: Type): string =>
      `(${this.expression(operands, left, place)}${gap}${operator} ${this.expression(operands, right, place)})`;

    if (type === 'string') {
      return recipe.form % 3 === 0
        ? join(recipe.pick % 2 === 0 ? 'and' : 'or', 'string')
        : `(${this.expression('string', left, place)}${gap}+ ${chosen(LITERALS.string, recipe.pick)})`;
    }
    if (type === 'boolean') {
      switch (recipe.form % 5) {
        case 0:
          return join(
            chosen(['<', '<=', '>', '>='], recipe.pick) ?? '<',
            'number',
          );
        case 1:
          return join(
            recipe.pick % 2 === 0 ? '==' : '!=',
            chosen(TYPES, recipe.pick >> 1) ?? 'number',
          );
        case 2:
          return `!${this.expression(chosen(TYPES, recipe.pick) ?? 'number', left, place)}`;
        default:
          return join(recipe.pick % 2 === 0 ? 'and' : 'or', 'boolean');
      }
    }
    switch (recipe.form) {
      case 4:
        return `-${this.expression('number', left, place)}`;
      case 5:
        return this.call(recipe, place) ?? join('+', 'number');
      case 6:
        return this.member(recipe, place) ?? join('-', 'number');
      case 7:
        return join(recipe.pick % 2 === 0 ? 'and' : 'or', 'number');
      default:
        return join(chosen(['+', '-', '*', '/'], recipe.form) ?? '+', 'number');
    }
  }

  private leaf(type: Type, recipe: ExprRecipe, place: Place): string {
    const visible = place.scope.variables.filter(
      (variable) => variable.type === type,
    );
    const variable = chosen(visible, recipe.pick);
    if (variable !== undefined && recipe.form > 2) {
      return variable.name;
    }
    return chosen(LITERALS[type], recipe.pick) ?? 'nil';
  }

  private call(recipe: ExprRecipe, place: Place): string | undefined {
    const callable = chosen(place.scope.callables, recipe.pick);
    if (callable === undefined || (place.inCallable && place.inLoop)) {
      return undefined;
    }
    const args = recipe.operands
      .slice(0, callable.arity)
      .map((operand) => this.expression('number', operand, place));
    return `${callable.name}(${args.join(', ')})`;
  }

  private member(recipe: ExprRecipe, place: Place): string | undefined {
    const instance = chosen(place.scope.instances, recipe.pick);
    const argument = recipe.operands[0];
    if (instance === undefined || argument === undefined) {
      return undefined;
    }
    if (place.inCallable && place.inLoop) {
      return `${instance}.v`;
    }
    const forms = [
      () => `${instance}.v`,
      () => `${instance}.get()`,
      () => `${instance}.add(${this.expression('number', argument, place)}).v`,
    ];
    return chosen(forms, recipe.pick >> 2)?.();
  }

  private statement(recipe: StmtRecipe, place: Place): string {
    switch (recipe.form) {
      case 1:
        return this.declaration(recipe, place);
      case 2:
        return this.assignment(recipe, place);
      case 3:
        return this.block(recipe.body, place);
      case 4:
        return `if (${this.expression('boolean', recipe.first, place)}) ${this.block(recipe.body, place)} else ${this.print(recipe.second, recipe.pick, place)}`;
      case 5:
        return this.loop(recipe, place);
      case 6:
        return this.function(recipe, place);
      case 7:
        return this.counter(recipe, place);
      case 8:
        return this.class(recipe, place);
      case 9:
        return this.method(recipe, place);
      case 10:
        return this.earlyReturn(recipe, place);
      case 11:
        return this.printObject(recipe, place);
      default:
        return this.print(recipe.first, recipe.pick, place);
    }
  }

  private print(recipe: ExprRecipe, pick: number, place: Place): string {
    const type = chosen(TYPES, pick) ?? 'number';
    return `print ${this.expression(type, recipe, place)};`;
  }

  private declaration(recipe: StmtRecipe, place: Place): string {
    const type = chosen(TYPES, recipe.pick) ?? 'number';
    const name = `${type.charAt(0)}${(recipe.pick >> 2) % 3}`;
    const { scope } = place;
    const variable = { name, type, writable: true };
    if (!scope.isGlobal && scope.declared.has(name)) {
      return `${name} = ${this.expression(type, recipe.first, place)};`;
    }
    const outside = scope.isGlobal
      ? place
      : {
          ...place,
          scope: { ...scope, variables: hide(scope.variables, [variable]) },
        };
    const initializer = this.expression(type, recipe.first, outside);
    scope.declared.add(name);
    scope.variables = [...hide(scope.variables, [variable]), variable];
    return `var ${name} = ${initializer};`;
  }

  private assignment(recipe: StmtRecipe, place: Place): string {
    const writable = place.scope.variables.filter((item) => item.writable);
    const variable = chosen(writable, recipe.pick);
    if (variable === undefined) {
      return this.print(recipe.first, recipe.pick, place);
    }
    return `${variable.name} = ${this.expression(variable.type, recipe.first, place)};`;
  }

  private block(body: readonly StmtRecipe[], place: Place): string {
    return `{\n${this.statements(body, { ...place, scope: inner(place.scope) })}\n}`;
  }

  private loop(recipe: StmtRecipe, place: Place): string {
    const index = this.fresh('k');
    const scope = inner(place.scope, [
      { name: index, type: 'number', writable: false },
    ]);
    const body = this.statements(recipe.body, {
      ...place,
      scope,
      inLoop: true,
    });
    return `for (var ${index} = 0; ${index} < ${recipe.pick % 4}; ${index} = ${index} + 1) {\n${body}\n}`;
  }

  private callableBody(
    recipe: StmtRecipe,
    place: Place,
    variables: readonly Variable[],
    returnsNumber: boolean,
  ): { body: string; inside: Place } {
    const inside = {
      scope: inner(place.scope, variables),
      inCallable: true,
      inLoop: false,
      returnsNumber,
    };
    return { body: this.statements(recipe.body, inside), inside };
  }

  private calls(expressions: readonly string[], place: Place): string {
    if (place.inCallable && place.inLoop) {
      return '';
    }
    return expressions.map((expression) => `\nprint ${expression};`).join('');
  }

  private function(recipe: StmtRecipe, place: Place): string {
    const name = this.fresh('f');
    const params = ['p', 'q']
      .slice(0, recipe.pick % 3)
      .map((param): Variable => ({
        name: param,
        type: 'number',
        writable: true,
      }));
    const { body, inside } = this.callableBody(recipe, place, params, true);
    const result = this.expression('number', recipe.first, inside);
    place.scope.callables.push({ name, arity: params.length });
    const args = params.map((_, index) =>
      chosen(LITERALS.number, recipe.pick + index),
    );
    const used = this.calls([`${name}(${args.join(', ')})`], place);
    return `fun ${name}(${params.map((param) => param.name).join(', ')}) {\n${body}\nreturn ${result};\n}${used}`;
  }

  private counter(recipe: StmtRecipe, place: Place): string {
    const maker = this.fresh('make');
    const total = this.fresh('total');
    const step = this.fresh('step');
    const look = this.fresh('look');
    const peek = this.fresh('peek');
    const handle = this.fresh('counter');
    const start = this.expression('number', recipe.first, place);
    const variables: Variable[] = [
      { name: total, type: 'number', writable: true },
      { name: 'd', type: 'number', writable: true },
    ];
    const { body } = this.callableBody(recipe, place, variables, true);
    place.scope.callables.push(
      { name: handle, arity: 1 },
      { name: peek, arity: 0 },
    );
    const call = `${handle}(${chosen(LITERALS.number, recipe.pick)})`;
    const used = this.calls([call, call, `${peek}()`], place);
    return `var ${peek};\nfun ${maker}() {\nvar ${total} = ${start};\nfun ${look}() { return ${total}; }\n${peek} = ${look};\nfun ${step}(d) {\n${total} = ${total} + d;\n${body}\nreturn ${total};\n}\nreturn ${step};\n}\nvar ${handle} = ${maker}();${used}`;
  }

  private class(recipe: StmtRecipe, place: Place): string {
    const name = this.fresh('C');
    const instance = this.fresh('o');
    const base =
      recipe.pick % 4 === 0
        ? undefined
        : chosen(place.scope.classes, recipe.pick >> 1);
    const field: Variable = { name: 'this.v', type: 'number', writable: true };
    const { body } = this.callableBody(recipe, place, [field], false);
    const extra = this.expression('number', recipe.second, {
      scope: inner(place.scope, [field]),
      inCallable: true,
      inLoop: false,
      returnsNumber: false,
    });
    const heir = base === undefined ? '' : ` < ${base}`;
    const init =
      base !== undefined && recipe.pick % 3 === 0
        ? ''
        : 'init(a) { this.v = a; }\n';
    const adder =
      base !== undefined && recipe.pick % 5 < 2
        ? ''
        : `add(d) {\nthis.v = this.v + d;\n${body}\nreturn this;\n}\n`;
    const got = base === undefined ? 'this.v' : 'super.get()';
    const argument = this.expression('number', recipe.first, place);
    place.scope.classes.push(name);
    place.scope.instances.push(instance);
    const added = chosen(LITERALS.number, recipe.pick);
    const used = this.calls(
      [`${instance}.get()`, `${instance}.add(${added}).get()`],
      place,
    );
    return `class ${name}${heir} {\n${init}get() { return ${got} + ${extra}; }\n${adder}}\nvar ${instance} = ${name}(${argument});${used}`;
  }

  private method(recipe: StmtRecipe, place: Place): string {
    const instance = chosen(place.scope.instances, recipe.pick);
    if (instance === undefined) {
      return this.print(recipe.first, recipe.pick, place);
    }
    const name = this.fresh('bound');
    place.scope.callables.push({ name, arity: 0 });
    const used = this.calls([`${name}()`], place);
    return `var ${name} = ${instance}.get;\nprint ${name};${used}`;
  }

  private earlyReturn(recipe: StmtRecipe, place: Place): string {
    if (!place.returnsNumber) {
      return this.print(recipe.first, recipe.pick, place);
    }
    return `if (${this.expression('boolean', recipe.first, place)}) return ${this.expression('number', recipe.second, place)};`;
  }

  private printObject(recipe: StmtRecipe, place: Place): string {
    const { callables, classes, instances } = place.scope;
    const names = [
      ...callables.map((callable) => callable.name),
      ...classes,
      ...instances,
      'clock',
    ];
    const name = chosen(names, recipe.pick) ?? 'clock';
    return `print ${name};\nprint ${name} == ${chosen(names, recipe.pick >> 3)};`;
  }
}

function finalState(scope: Scope): string {
  return [
    ...scope.variables.map((variable) => `print ${variable.name};`),
    ...scope.instances.map((instance) => `print ${instance}.v;`),
  ].join('\n');
}

export function writeProgram(
  statements: readonly StmtRecipe[],
  failure = '',
  position = 0,
): string {
  const writer = new Writer();
  const place: Place = {
    scope: globalScope(),
    inCallable: false,
    inLoop: false,
    returnsNumber: false,
  };
  const before = position % (statements.length + 1);
  const head = writer.statements(statements.slice(0, before), place);
  const tail = writer.statements(statements.slice(before), place);
  return [head, failure, tail, finalState(place.scope)]
    .filter((part) => part !== '')
    .join('\n');
}

import { describe, expect, it } from 'vitest';
import { Chunk, CompiledFunction } from '../../../src/bytecode/chunk';
import { stringify } from '../../../src/runtime/values';
import { Closure } from '../../../src/vm/closure';
import { BoundMethod, VmClass, VmInstance } from '../../../src/vm/vm-class';

const method = (name: string, arity: number): Closure =>
  new Closure(new CompiledFunction(name, arity, new Chunk()), []);

describe('vm class', () => {
  it('prints as its name', () => {
    expect(stringify(new VmClass('Harbor'))).toBe('Harbor');
  });

  it('takes no arguments', () => {
    expect(new VmClass('Harbor').arity).toBe(0);
  });

  it('starts without an initializer', () => {
    expect(new VmClass('Harbor').initializer).toBeUndefined();
  });

  it('takes the arguments of its init method', () => {
    const harbor = new VmClass('Harbor');

    harbor.methods.set('init', method('init', 2));

    expect(harbor.arity).toBe(2);
  });

  it('gives its init method as the initializer', () => {
    const harbor = new VmClass('Harbor');
    const init = method('init', 0);

    harbor.methods.set('init', init);

    expect(harbor.initializer).toBe(init);
  });

  it('takes no arguments for a method that is not init', () => {
    const harbor = new VmClass('Harbor');

    harbor.methods.set('dock', method('dock', 3));

    expect(harbor.arity).toBe(0);
  });
});

describe('bound method', () => {
  const receiver = new VmInstance(new VmClass('Harbor'));

  it('prints as a function with the method name', () => {
    expect(stringify(new BoundMethod(receiver, method('dock', 0)))).toBe(
      '<fn dock>',
    );
  });

  it('takes the arguments of the method', () => {
    expect(new BoundMethod(receiver, method('dock', 3)).arity).toBe(3);
  });

  it('keeps its receiver and method', () => {
    const dock = method('dock', 0);
    const bound = new BoundMethod(receiver, dock);

    expect([bound.receiver, bound.method]).toEqual([receiver, dock]);
  });
});

describe('vm instance', () => {
  it('prints as an instance of its class', () => {
    expect(stringify(new VmInstance(new VmClass('Harbor')))).toBe(
      'Harbor instance',
    );
  });

  it('starts without fields', () => {
    expect(new VmInstance(new VmClass('Harbor')).fields.size).toBe(0);
  });

  it('keeps its fields apart from another instance of the class', () => {
    const harbor = new VmClass('Harbor');
    const first = new VmInstance(harbor);

    first.fields.set('depth', 12);

    expect(new VmInstance(harbor).fields.has('depth')).toBe(false);
  });
});

describe('vm class: inheritance', () => {
  const parent = (): VmClass => {
    const pier = new VmClass('Pier');
    pier.methods.set('init', method('init', 2));
    pier.methods.set('dock', method('dock', 0));
    return pier;
  };

  it('takes the methods of its superclass', () => {
    const pier = parent();
    const harbor = new VmClass('Harbor');

    harbor.inheritFrom(pier);

    expect(harbor.methods.get('dock')).toBe(pier.methods.get('dock'));
  });

  it('takes the arguments of an inherited init', () => {
    const harbor = new VmClass('Harbor');

    harbor.inheritFrom(parent());

    expect(harbor.arity).toBe(2);
  });

  it('replaces an inherited method with its own', () => {
    const harbor = new VmClass('Harbor');
    const own = method('dock', 1);

    harbor.inheritFrom(parent());
    harbor.methods.set('dock', own);

    expect(harbor.methods.get('dock')).toBe(own);
  });

  it('does not add its methods to the superclass', () => {
    const pier = parent();
    const harbor = new VmClass('Harbor');

    harbor.inheritFrom(pier);
    harbor.methods.set('anchor', method('anchor', 0));

    expect(pier.methods.has('anchor')).toBe(false);
  });
});

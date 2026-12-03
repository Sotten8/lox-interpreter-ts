import { describe, expect, it } from 'vitest';
import { stringify } from '../../../src/runtime/values';
import { VmClass, VmInstance } from '../../../src/vm/vm-class';

describe('vm class', () => {
  it('prints as its name', () => {
    expect(stringify(new VmClass('Harbor'))).toBe('Harbor');
  });

  it('takes no arguments', () => {
    expect(new VmClass('Harbor').arity).toBe(0);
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

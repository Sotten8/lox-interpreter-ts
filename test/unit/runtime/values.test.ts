import { describe, expect, it } from 'vitest';
import {
  isEqual,
  isTruthy,
  stringify,
  type LoxValue,
} from '../../../src/runtime/values';

describe('isTruthy function tests', () => {
  it.each<[string, LoxValue]>([
    ['nil', null],
    ['false', false],
  ])('treats %s as false', (_, value) => {
    expect(isTruthy(value)).toBe(false);
  });

  it.each<[string, LoxValue]>([
    ['true', true],
    ['zero', 0],
    ['the empty string', ''],
    ['NaN', NaN],
  ])('treats %s as true', (_, value) => {
    expect(isTruthy(value)).toBe(true);
  });
});

describe('isEqual function tests', () => {
  it.each<[string, LoxValue, LoxValue, boolean]>([
    ['nil and nil', null, null, true],
    ['true and true', true, true, true],
    ['the same strings', 'ab', 'ab', true],
    ['different numbers', 1, 2, false],
  ])('compares %s of the same type by value', (_, left, right, expected) => {
    expect(isEqual(left, right)).toBe(expected);
  });

  const values: LoxValue[] = [null, false, 0, '', '0'];
  const differentPairs = values.flatMap((left) =>
    values
      .filter((right) => right !== left)
      .map((right): [LoxValue, LoxValue] => [left, right]),
  );

  it.each(differentPairs)('treats %j and %j as not equal', (left, right) => {
    expect(isEqual(left, right)).toBe(false);
  });

  it('does not equal NaN to NaN', () => {
    expect(isEqual(NaN, NaN)).toBe(false);
  });

  it('equals 0 to -0', () => {
    expect(isEqual(0, -0)).toBe(true);
  });
});

describe('stringify function tests', () => {
  it.each<[string, LoxValue, string]>([
    ['nil', null, 'nil'],
    ['true', true, 'true'],
    ['a string', 'hi', 'hi'],
    ['the empty string', '', ''],
  ])('writes %s', (_, value, printed) => {
    expect(stringify(value)).toBe(printed);
  });

  it.each<[number, string]>([
    [7, '7'],
    [3.5, '3.5'],
    [0, '0'],
  ])('writes the number %s without a trailing .0', (value, printed) => {
    expect(stringify(value)).toBe(printed);
  });

  it.each<[string, number, string]>([
    ['-0', -0, '-0'],
    ['Infinity', Infinity, 'Infinity'],
    ['-Infinity', -Infinity, '-Infinity'],
    ['NaN', NaN, 'NaN'],
  ])('writes %s', (_, value, printed) => {
    expect(stringify(value)).toBe(printed);
  });

  const shelf: LoxValue = { kind: 'class', name: 'Shelf' };

  it.each<[string, LoxValue, string]>([
    ['a function', { kind: 'function', name: 'sort' }, '<fn sort>'],
    ['a built-in function', { kind: 'native' }, '<native fn>'],
    ['a class', shelf, 'Shelf'],
    ['an instance', { kind: 'instance', loxClass: shelf }, 'Shelf instance'],
  ])('writes %s that no backend created', (_, value, printed) => {
    expect(stringify(value)).toBe(printed);
  });
});

describe('values: objects', () => {
  const lamp: LoxValue = { kind: 'function', name: 'lamp' };

  it.each<[string, LoxValue]>([
    ['a function', lamp],
    ['a built-in function', { kind: 'native' }],
    ['a class', { kind: 'class', name: 'Lamp' }],
  ])('treats %s as true', (_, value) => {
    expect(isTruthy(value)).toBe(true);
  });

  it('equals an object to itself', () => {
    expect(isEqual(lamp, lamp)).toBe(true);
  });

  it('does not equal two objects that look the same', () => {
    expect(isEqual(lamp, { kind: 'function', name: 'lamp' })).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { format } from '../../../src/syntax/formatter';
import { MAX_TREE_HEIGHT, parse } from '../../../src/syntax/parser';
import { scan } from '../../../src/syntax/scanner';

const reformatted = (source: string): string => {
  const { statements, errors } = parse(scan(source).tokens);
  expect(errors).toEqual([]);
  return format(statements);
};

const lines = (...parts: string[]): string => parts.join('\n');

describe('format', () => {
  it.each([
    ['print 1+2*(3-1);', 'print 1 + 2 * (3 - 1);'],
    ['print a or b and!c;', 'print a or b and !c;'],
    ['print - - 4;', 'print --4;'],
    ['total=other=7;', 'total = other = 7;'],
    ['shape.side.length=area(2,3)(4);', 'shape.side.length = area(2, 3)(4);'],
    ['var empty;var none=nil;', lines('var empty;', 'var none = nil;')],
    ['print true!=false;', 'print true != false;'],
    [
      'if(a)b();else if(c){}else d=1;',
      'if (a) b(); else if (c) {} else d = 1;',
    ],
    ['while(left>0)left=left-1;', 'while (left > 0) left = left - 1;'],
    ['fun idle(){}', 'fun idle() {}'],
    [
      'fun sum(a,b){if(a)return;return a+b;}',
      lines('fun sum(a, b) {', '  if (a) return;', '  return a + b;', '}'),
    ],
    [
      'class Cat<Pet{say(word){return super.say(word)+this.name;}}',
      lines(
        'class Cat < Pet {',
        '  say(word) {',
        '    return super.say(word) + this.name;',
        '  }',
        '}',
      ),
    ],
    ['class Stone{}', 'class Stone {}'],
    ['{{print 1;}}', lines('{', '  {', '    print 1;', '  }', '}')],
  ])('writes %j as Lox code', (source, expected) => {
    expect(reformatted(source)).toBe(expected);
  });

  it.each([
    [
      'for(var i=0;i<3;i=i+1)print i;',
      lines(
        '{',
        '  var i = 0;',
        '  while (i < 3) {',
        '    print i;',
        '    i = i + 1;',
        '  }',
        '}',
      ),
    ],
    ['for(;;){}', 'while (true) {}'],
    ['for(;ready;)wait();', 'while (ready) wait();'],
    [
      'for(start();;step())run();',
      lines(
        '{',
        '  start();',
        '  while (true) {',
        '    run();',
        '    step();',
        '  }',
        '}',
      ),
    ],
  ])('writes the loop %j the way the parser rewrote it', (source, expected) => {
    expect(reformatted(source)).toBe(expected);
  });

  it('keeps the lines of a string unchanged inside a block', () => {
    expect(reformatted('{print "first\nsecond";}')).toBe(
      lines('{', '  print "first\nsecond";', '}'),
    );
  });

  it.each([
    ['1000000000000000000000'],
    ['122999999999999998473273344'],
    ['0.0000001'],
    ['0.000000000125'],
    ['12.5'],
    ['0'],
  ])('writes the number %s without an exponent', (number) => {
    expect(reformatted(`print ${number};`)).toBe(`print ${number};`);
  });

  it('writes a number too large for a double as one that overflows too', () => {
    expect(reformatted(`print ${'7'.repeat(400)};`)).toBe(
      `print 1${'0'.repeat(309)};`,
    );
  });

  it.each([
    ['operators', `print 1${' + 1'.repeat(MAX_TREE_HEIGHT - 2)};`],
    [
      '`else if` branches',
      `if (a) {}${' else if (a) {}'.repeat(MAX_TREE_HEIGHT - 2)}`,
    ],
    ['calls', `f${'()'.repeat(MAX_TREE_HEIGHT - 2)};`],
  ])('writes a tree of %s at the height limit', (_, source) => {
    expect(reformatted(source)).toBe(source);
  });
});

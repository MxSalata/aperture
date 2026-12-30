import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '../csv';

describe('csv export', () => {
  it('quotes fields with separators, quotes and line breaks (RFC 4180)', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(12.5)).toBe('12.5');
    expect(csvCell(true)).toBe('true');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });
  it('neutralises spreadsheet formulas in server-controlled text', () => {
    expect(csvCell('=HYPERLINK("http://evil")')).toBe('"\'=HYPERLINK(""http://evil"")"');
    expect(csvCell('+1234')).toBe("'+1234");
    expect(csvCell('@import')).toBe("'@import");
    expect(csvCell('-5 degrees')).toBe("'-5 degrees");
    expect(csvCell(-5)).toBe('-5');
  });
  it('neutralises a formula that a spreadsheet separating by semicolon or tab would find inside a cell', () => {
    // Quoted as well, though such a spreadsheet does not see the quotes of a cell in the middle of a line.
    expect(csvCell('x;=1+1')).toBe(`"x;'=1+1"`);
    expect(csvCell('x\t@SUM(A1)')).toBe(`"x\t'@SUM(A1)"`);
    expect(csvCell('x\n=1+1')).toBe(`"x\n'=1+1"`);
    expect(csvCell('x\r\n;  +1+1')).toBe(`"x\r\n;  '+1+1"`);
    expect(csvCell('a;=1;=2')).toBe(`"a;'=1;'=2"`);
    expect(csvCell({ note: 'x;=1+1' })).toBe(`"{""note"":""x;'=1+1""}"`);
    expect(csvCell('x;"=1+1')).toBe(`"x;""'=1+1"`);
    // A space in front does not save it either.
    expect(csvCell('  =1+1')).toBe("  '=1+1");
    expect(csvCell('\tplain')).toBe(`"'\tplain"`);
  });
  it('neutralises a negative number at the start of a row when the next cell would go on from it', () => {
    // Where a semicolon separates, a comma is the decimal sign: "-5,3+1" is one cell, and a formula.
    const row = (...cells: unknown[]) => toCsv(['a'], [cells]).split('\r\n')[1];
    expect(row(-5, '3+1')).toBe("'-5,3+1");
    expect(row('-5', '3+1', 'x')).toBe("'-5,3+1,x");
    expect(row(' -5', ' 3+1')).toBe("' -5, 3+1");
    expect(row(-5, '*2')).toBe("'-5,*2");
    expect(row(-5, 'e3+1')).toBe("'-5,e3+1");
    expect(row(-5, '(1)')).toBe("'-5,(1)");
    expect(row(-5, -3, '1+1')).toBe("'-5,-3,1+1");
    expect(toCsv(['-5', '3+1'], [])).toContain("'-5,3+1");
    // Numbers, words and nothing at all do not go on from it: it stays a number.
    expect(row(-5)).toBe('-5');
    expect(row(-5, 3)).toBe('-5,3');
    expect(row(-5, -3)).toBe('-5,-3');
    expect(row(-5, 3.5, '3+1')).toBe('-5,3.5,3+1');
    expect(row(-5, 'jdoe', '3+1')).toBe('-5,jdoe,3+1');
    expect(row(-5, null, '3+1')).toBe('-5,,3+1');
    expect(row(-5, '3+1, x')).toBe('-5,"3+1, x"');
    expect(row(-5, '=1+1')).toBe("-5,'=1+1");
    expect(row(5, '3+1')).toBe('5,3+1');
  });
  it('leaves what cannot start a formula as it is', () => {
    expect(csvCell('a=b; c - d')).toBe('"a=b; c - d"');
    expect(csvCell('5;-5; -2.5')).toBe('"5;-5; -2.5"');
    // In quotes the text is one cell, and a line break ends no formula: "-5" goes on with "*2".
    expect(csvCell('-5\n*2')).toBe('"\'-5\n*2"');
    expect(csvCell('-5\r\n&A1')).toBe('"\'-5\r\n&A1"');
    expect(csvCell(' -5\n&A1')).toBe('" \'-5\n&A1"');
    expect(csvCell('\n-5\n&A1')).toBe('"\n\'-5\n&A1"');
    expect(csvCell('-5;*2')).toBe('"\'-5;*2"');
    expect(csvCell('-5\n')).toBe('"-5\n"');
    expect(csvCell('x\n-5\n')).toBe('"x\n-5\n"');
    expect(csvCell('jdoe@example.test')).toBe('jdoe@example.test');
  });
  it('writes a BOM, a header row and CRLF line ends', () => {
    expect(
      toCsv(
        ['Name', 'PID'],
        [
          ['jdoe', 1234],
          ['sys', null],
        ],
      ),
    ).toBe('﻿Name,PID\r\njdoe,1234\r\nsys,\r\n');
  });
});

describe('csvCell numbers in text', () => {
  it('keeps negative numbers as numbers and still neutralises formulas', () => {
    expect(csvCell('-5')).toBe('-5');
    expect(csvCell('+3.25')).toBe("'+3.25");
    expect(csvCell('-1e-3')).toBe('-1e-3');
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
  });
});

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
  it('leaves what cannot start a formula as it is', () => {
    expect(csvCell('a=b; c - d')).toBe('"a=b; c - d"');
    expect(csvCell('5;-5; -2.5')).toBe('"5;-5; -2.5"');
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

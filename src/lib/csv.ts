/**
 * CSV export (RFC 4180): CRLF line ends, fields quoted when they contain a separator, a quote
 * or a line break, quotes doubled. An apostrophe goes in front of what a spreadsheet would
 * evaluate as a formula (it starts with `=`, `+`, `-` or `@`): audit records and process names
 * carry server-controlled text, and a CSV must never execute it.
 *
 * A formula need not start the text. A spreadsheet that separates by semicolon (Excel with a
 * Polish or German locale) or by tab cuts this file at those too, whatever stands between
 * commas and quotes here, and a line break starts a row; spaces or a quote in front change
 * nothing.
 */
const FORMULA = /(^|[;\t\r\n])((?:[^\S\t\r\n]|")*)([=+\-@][^;\t\r\n]*)/g;
/**
 * A negative number ("-5", "-1e-3") starts like a formula but is none: it stays a number.
 * A leading "+" keeps its apostrophe, so "+48 22 …" is not turned into a bare number.
 */
const NEGATIVE_NUMBER = /^-(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
/**
 * What can go on from a negative number at the start of a row: "-5,3+1" is one cell, and a formula,
 * where a semicolon separates and a comma is the decimal sign. Words cannot, a quote cannot, and after
 * another unsigned number comes a second comma, which cannot either.
 */
const GOES_ON = /^(?!\d+(\.\d+)?$)([^\s\p{L}"'_]|e[\d+-])/iu;
/** UTF-8 byte-order mark, so spreadsheets read accented text correctly. */
const BOM = String.fromCharCode(0xfeff);

function withoutFormulas(text: string): string {
  const safe = text.replace(FORMULA, (all, start: string, skipped: string, cell: string, at: number) => {
    // In quotes the text is one cell, and a formula goes on after a line break ("-5", then "*2"): what comes
    // first in it is a number only when nothing follows.
    const whole = text.slice(0, at).trim() ? cell : text.slice(at).replace(/^[\s;"]+/, '');
    return NEGATIVE_NUMBER.test(whole.trimEnd()) ? all : `${start}${skipped}'${cell}`;
  });
  return /^[\t\r]/.test(safe) ? `'${safe}` : safe;
}

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (typeof value === 'number' || typeof value === 'boolean') text = String(value);
  else if (value instanceof Date) text = value.toISOString();
  else text = withoutFormulas(typeof value === 'string' ? value : JSON.stringify(value));
  return /[",;\t\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRow(values: unknown[]): string {
  const cells = values.map(csvCell);
  const isNegative = (cell: string) => NEGATIVE_NUMBER.test(cell.trim());
  const next = cells.find((cell) => !isNegative(cell));
  if (next !== cells[0] && GOES_ON.test(next?.trim() ?? '')) cells[0] = `'${cells[0]}`;
  return cells.join(',');
}

/** Header row plus data rows; a UTF-8 byte-order mark makes spreadsheets read accents correctly. */
export function toCsv(headers: string[], rows: unknown[][]): string {
  return BOM + [headers, ...rows].map((row) => `${csvRow(row)}\r\n`).join('');
}

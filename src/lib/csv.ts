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
/** UTF-8 byte-order mark, so spreadsheets read accented text correctly. */
const BOM = String.fromCharCode(0xfeff);

function withoutFormulas(text: string): string {
  const safe = text.replace(FORMULA, (all, start: string, skipped: string, cell: string) =>
    NEGATIVE_NUMBER.test(cell.trimEnd()) ? all : `${start}${skipped}'${cell}`,
  );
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

/** Header row plus data rows; a UTF-8 byte-order mark makes spreadsheets read accents correctly. */
export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  return BOM + lines.join('\r\n') + '\r\n';
}

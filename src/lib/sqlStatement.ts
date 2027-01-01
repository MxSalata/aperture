/**
 * What an SQL statement does, judged from its text before it is sent: the SQL explorer asks before
 * anything that may change data, and a read-only tab refuses it. Atelier runs whatever the account's
 * SQL privileges allow, so this is a warning for the person typing, not a control: IRIS decides.
 *
 * Only a statement whose first keyword is SELECT, EXPLAIN or WITH (a common table expression feeding
 * a SELECT) is a read; everything else, a CALL included (a procedure may write), is a change. So is a
 * SELECT that calls a stored function (`%iKnow_Objects.DeleteDomain(1)`): IRIS runs SqlProc class methods
 * as such, and some write. Without a schema, IRIS looks for it in the default one: every name that is none
 * of IRIS's own (`BUILT_IN`) counts as a stored function. An EXPLAIN STAT runs its statement, and is judged by it.
 */
export interface StatementKind {
  read: boolean;
  /**
   * The first keyword, upper case (`SELECT`, `INSERT`, `CREATE`, ...); empty when there is no statement
   * (an empty text, or comments only), which is not a read: nothing is sent.
   */
  keyword: string;
  /** For a change: what it touches, in a few words, for the warning. */
  effect?: string;
}

const EFFECTS: Record<string, string> = {
  INSERT: 'adds rows',
  UPDATE: 'changes rows',
  DELETE: 'deletes rows',
  TRUNCATE: 'deletes every row of a table',
  CREATE: 'creates an object (table, view, index, procedure...)',
  DROP: 'drops an object and, for a table, its data',
  ALTER: 'changes the definition of an object',
  GRANT: 'gives privileges',
  REVOKE: 'takes privileges away',
  CALL: 'runs a stored procedure, which may change data',
  FUNCTION: 'calls a stored function, which may change data',
  SET: 'changes a setting',
  LOCK: 'locks a table',
  INSERT_OR_UPDATE: 'adds or changes rows',
};

/**
 * The text without comments (`-- ...` and `/* ... *\/`) and without the contents of string literals
 * (`'...'`) and delimited identifiers (`"..."`), read left to right in one pass, so an apostrophe in a
 * comment or `--` in a string hides nothing. An unclosed literal or comment runs to the end.
 */
export function stripSql(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "'" || c === '"') {
      // A doubled quote inside is the quote itself.
      let j = i + 1;
      while (j < sql.length && (sql[j] !== c || sql[j + 1] === c)) j += sql[j] === c ? 2 : 1;
      out += c + c;
      i = j + 1;
    } else if (c === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      out += ' ';
      i = end < 0 ? sql.length : end;
    } else if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      out += ' ';
      i = end < 0 ? sql.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out.trim();
}

/**
 * The functions of IRIS's own SQL, and the other words of a query that a bracket can follow. For most of them
 * IRIS 2026.2 and 2026.3 look for no stored function, as they do for every other name (SQLCODE -359); so it is
 * with every name that begins with a "$". About 25, such as LOG, CONCAT or WEEK, run a stored function where
 * somebody made one of that name: they count as IRIS's own here.
 */
const BUILT_IN = new Set(
  `ABS ACOS ASCII ASIN ATAN ATAN2 AVG CAST CEILING CHAR CHARACTER_LENGTH CHARINDEX CHAR_LENGTH COALESCE CONCAT
  CONVERT COS COT COUNT CUME_DIST CURDATE CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP CURTIME DATABASE DATALENGTH
  DATE DATEADD DATEDIFF DATENAME DATEPART DATE_TRUNC DAY DAYNAME DAYOFMONTH DAYOFWEEK DAYOFYEAR DECODE DEGREES
  DENSE_RANK EMBEDDING EXP FIRST_VALUE FLOOR GETDATE GETUTCDATE GREATEST HASHBYTES HOUR IFNULL INSTR ISNULL
  ISNUMERIC JSON_ARRAY JSON_ARRAYAGG JSON_OBJECT JSON_OBJECTAGG LAG LAST_DAY LAST_IDENTITY LAST_VALUE LCASE LEAD
  LEAST LEFT LEN LENGTH LIST LOG LOG10 LOWER LPAD LTRIM MAX MIN MINUTE MOD MONTH MONTHNAME NOW NTH_VALUE NTILE
  NULLIF NVL PATINDEX PERCENT_RANK PI POSITION POWER PREDICT PROBABILITY QUARTER RADIANS RANK REPEAT REPLACE
  REPLICATE REVERSE RIGHT ROUND ROW_NUMBER RPAD RTRIM SEARCH_INDEX SECOND SIGN SIN SPACE SQRT SQUARE STDDEV
  STDDEV_POP STDDEV_SAMP STR STRING STUFF SUBSTR SUBSTRING SUM SYSDATE TAN TIMESTAMPADD TIMESTAMPDIFF TOCHAR
  TODATE TO_CHAR TO_DATE TO_NUMBER TO_POSIXTIME TO_TIMESTAMP TO_VECTOR TRIM TRUNCATE UCASE UNIX_TIMESTAMP UPPER
  USER VARIANCE VAR_POP VAR_SAMP VECTOR_COSINE VECTOR_DOT_PRODUCT WEEK XMLAGG XMLCONCAT XMLELEMENT XMLFOREST YEAR
  %ALPHAUP %BITMAPCHUNK %CHUNK %COLLATE %DLIST %EXACT %EXTERNAL %INTERNAL %MINUS %MVR %OBJECT %ODBCIN %ODBCOUT
  %OID %PLUS %SIMILARITY %SQLSTRING %SQLUPPER %STRING %TRUNCATE %UPPER %VHASH

  ALL AND ANY AS BETWEEN BY CASE DISTINCT ELSE ESCAPE EXCEPT EXISTS FIRST FROM HAVING IN INTERSECT IS JOIN LIKE NEXT
  NOT ON OR SELECT SOME THEN TOP UNION USING VALUES WHEN WHERE WITH %AFTERHAVING %ALLINDEX %FOREACH %FULL %IGNOREINDEX
  %INLIST %INORDER %MATCHES %NOFLATTEN %NOINDEX %NOMERGE %NOREDUCE %NOSVSO %NOTOPOPT %NOUNIONOROPT %PARALLEL
  %STARTSWITH %STARTTABLE CHARACTER DEC DECIMAL DOUBLE FLOAT NCHAR NUMERIC TIME VARCHAR VARYING`.split(/\s+/),
);
/** Words that a stored function could be named after, but that stand before a bracket in a query of IRIS's. */
const CLAUSES = new Set(
  'COLUMNS JSON_TABLE LATERAL LIMIT OFFSET OVER SIZE XMLATTRIBUTES %ELEMENT %INSET %PATTERN'.split(' '),
);

/** A name as IRIS takes it, or a delimited one, which `stripSql` leaves as `""`. */
const NAME = '(?:""|[\\p{L}_%$@#][\\p{L}\\p{N}_%$@#]*)';
/** Types with a length that are no words of IRIS's SQL: `CONVERT(VARBINARY(5), x)`, but `{fn CONVERT(f(1), ...)}`. */
const TYPE =
  '(?:N?VARCHAR2?|(?:VAR)?BINARY|NUMBER|TIMESTAMP|DATETIME2?|(?:BIG|SMALL|TINY)?INT|INTEGER|BIT|(?:SMALL)?MONEY|REAL|TEXT|IMAGE|SYSNAME|UNIQUEIDENTIFIER)\\s*\\(';
/** `name (`, with what tells of the name: the dot behind its schema, or the CAST or CONVERT it is a type in. */
const CALL = new RegExp(`(?:(\\.)\\s*|\\b(AS\\s+|CONVERT\\s*\\(\\s*(?=${TYPE})))?(${NAME})\\s*\\(`, 'giu');
/** The columns of a common table expression: `WITH t (a, b) AS (`. */
const CTE_COLUMNS = new RegExp(`${NAME}\\s*\\([^()]*\\)\\s*(?=AS\\s*\\()`, 'giu');

/** Whether the text of a query (out of `stripSql`) calls a stored function. */
function callsStoredFunction(text: string): boolean {
  for (const [, schema, type, name] of text.replace(CTE_COLUMNS, ' ').matchAll(CALL)) {
    const word = name.toUpperCase();
    if (schema) return true;
    if (type || BUILT_IN.has(word) || CLAUSES.has(word) || /^\$(?!\$)/.test(word)) continue;
    return true;
  }
  return false;
}

export function classifyStatement(sql: string): StatementKind {
  const text = stripSql(sql);
  const words = text.toUpperCase().match(/[A-Z_%]+/g) ?? [];
  const first = words[0] ?? '';
  if (!first) return { read: false, keyword: '' };
  if (first === 'EXPLAIN') {
    // EXPLAIN only plans its statement, but with the word STAT (or STATS) it runs it, for the figures.
    const [options] = /^EXPLAIN\s+(?:(?:ALT|STATS?)\b\s*)*/i.exec(text) ?? [''];
    const run = /\bSTATS?\b/i.test(options) && classifyStatement(text.slice(options.length));
    return run && !run.read ? { ...run, keyword: first } : { read: true, keyword: first };
  }
  // A CTE reads unless the statement it feeds writes.
  const writes = first === 'WITH' && words.find((w) => ['INSERT', 'UPDATE', 'DELETE'].includes(w));
  if (writes) return { read: false, keyword: writes, effect: EFFECTS[writes] };
  if (first === 'SELECT' || first === 'WITH')
    return callsStoredFunction(text)
      ? { read: false, keyword: first, effect: EFFECTS.FUNCTION }
      : { read: true, keyword: first };
  const keyword =
    first === 'INSERT' && words[1] === 'OR' && words[2] === 'UPDATE' ? 'INSERT_OR_UPDATE' : first;
  return {
    read: false,
    keyword: keyword.replace('_OR_', ' OR '),
    effect: EFFECTS[keyword] ?? 'may change data',
  };
}

/** A name as a delimited identifier (`"Sample"."Person"`), so a reserved word or any character is fine. */
export const quoteIdentifier = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** How many `?` placeholders a statement has (outside strings and comments). */
export const placeholders = (sql: string) => (stripSql(sql).match(/\?/g) ?? []).length;

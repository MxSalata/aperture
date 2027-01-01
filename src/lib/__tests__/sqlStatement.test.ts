import { describe, expect, it } from 'vitest';
import { classifyStatement, placeholders, quoteIdentifier, stripSql } from '../sqlStatement';

describe('what a statement does', () => {
  it('reads with SELECT, EXPLAIN and a CTE that feeds a SELECT', () => {
    expect(classifyStatement('SELECT 1')).toMatchObject({ read: true, keyword: 'SELECT' });
    expect(classifyStatement('  explain select * from t')).toMatchObject({ read: true, keyword: 'EXPLAIN' });
    expect(classifyStatement('WITH x AS (SELECT 1 AS a) SELECT a FROM x')).toMatchObject({ read: true });
  });

  it('changes data with everything else, a CALL and a writing CTE included', () => {
    expect(classifyStatement('DELETE FROM t')).toMatchObject({
      read: false,
      keyword: 'DELETE',
      effect: 'deletes rows',
    });
    expect(classifyStatement('insert or update into t (a) values (1)')).toMatchObject({
      read: false,
      keyword: 'INSERT OR UPDATE',
    });
    expect(classifyStatement('CALL Sample.Purge()')).toMatchObject({ read: false, keyword: 'CALL' });
    expect(classifyStatement('WITH x AS (SELECT 1 AS a) DELETE FROM t')).toMatchObject({
      read: false,
      keyword: 'DELETE',
    });
    expect(classifyStatement('VACUUM')).toMatchObject({ read: false, effect: 'may change data' });
  });

  it('takes a SELECT that calls a stored function for a change, and a built-in function for a read', () => {
    expect(classifyStatement('SELECT %iKnow_Objects.DeleteDomain(1)')).toEqual({
      read: false,
      keyword: 'SELECT',
      effect: 'calls a stored function, which may change data',
    });
    expect(classifyStatement('SELECT "Sample" . "Purge" (?)')).toMatchObject({ read: false });
    expect(classifyStatement('WITH x AS (SELECT Sample.Next() AS a) SELECT a FROM x')).toMatchObject({
      read: false,
      keyword: 'WITH',
    });
    expect(
      classifyStatement(
        "SELECT COUNT(*), UPPER(p.Name), %SQLUPPER('a.b(') FROM Sample.Person p WHERE p.ID IN (1)",
      ),
    ).toMatchObject({ read: true });
    expect(classifyStatement('SELECT TOP 100 * FROM "Sample"."Person"')).toMatchObject({ read: true });
    // A plan runs nothing.
    expect(classifyStatement('EXPLAIN SELECT Sample.Purge()')).toMatchObject({ read: true });
    expect(classifyStatement('EXPLAIN ALT SELECT Purge()')).toMatchObject({ read: true, keyword: 'EXPLAIN' });
  });

  it('judges an EXPLAIN STAT by its statement, which IRIS runs', () => {
    for (const sql of [
      'EXPLAIN STAT SELECT Purge()',
      'explain alt stat select Sample.Purge()',
      'EXPLAIN STATS SELECT Purge()',
      'EXPLAIN STAT DELETE FROM t',
    ])
      expect(classifyStatement(sql)).toMatchObject({ read: false, keyword: 'EXPLAIN' });
    expect(classifyStatement('EXPLAIN STAT SELECT UPPER(Name) FROM stat')).toMatchObject({ read: true });
    expect(classifyStatement('EXPLAIN SELECT Purge() AS stat')).toMatchObject({ read: true });
  });

  it.each([
    'SELECT Purge(1)',
    'select purge (?)',
    'SELECT "Purge"(1)',
    'SELECT %Purge(1)',
    'SELECT L\u00f6schen(1)',
    'SELECT Sample.L\u00f6schen(1)',
    'SELECT Sample.Length(Name) FROM Sample.Person',
    'SELECT $$Purge^Sample(1)',
    'SELECT $$Purge(1)',
    'SELECT a FROM Purge(1)',
    'SELECT UPPER(Purge(Name)) FROM Sample.Person',
    'SELECT CAST(Purge(1) AS VARCHAR(5))',
    'SELECT CONVERT(VARCHAR(5), Purge(1))',
    'SELECT {fn CONVERT(Purge(1), SQL_VARCHAR)}',
    'SELECT Name FROM Sample.Person WHERE Age > ALL (SELECT Purge(Age) FROM Sample.Person)',
    'WITH x (a) AS (SELECT Purge(1)) SELECT a FROM x',
  ])('takes a stored function for a change without its schema too: %s', (sql) => {
    expect(classifyStatement(sql)).toMatchObject({
      read: false,
      effect: 'calls a stored function, which may change data',
    });
  });

  it.each([
    'SELECT $LENGTH(Name), $LISTGET(Tags, 1), {fn UCASE(Name)} FROM Sample.Person',
    "SELECT TO_CHAR(DOB, 'YYYY'), DATEDIFF('yy', DOB, CURRENT_DATE), NVL(Age, 0), CURRENT_TIMESTAMP(3) FROM Sample.Person",
    'SELECT CAST(a AS VARBINARY(5)), CONVERT(VARBINARY (5), b), CAST(c AS NUMERIC(10, 2)) FROM Sample.T',
    'SELECT COUNT(DISTINCT BY(City) Name %FOREACH(City)), SUM(Age) OVER (PARTITION BY City) FROM Sample.Person',
    'SELECT TOP (5) Name FROM %IGNOREINDEX (A) Sample.Person AS p JOIN (SELECT 1 AS a) AS q ON (q.a = p.ID)',
    'SELECT Name FROM Sample.Person WHERE (Age IN (1, 2) OR NOT (Age BETWEEN (1) AND (9))) AND EXISTS (SELECT 1)',
    'SELECT Name FROM Sample.Person WHERE City %INLIST (?) UNION ALL (SELECT Name FROM Sample.Pet) LIMIT (5)',
    "SELECT x FROM JSON_TABLE('[1]', '$' COLUMNS (x VARCHAR(5) PATH '$'))",
    'WITH x (a, b) AS (SELECT 1, 2), "y" (c) AS (SELECT 3) SELECT a FROM x, "y"',
    'SELECT VECTOR_COSINE(v, TO_VECTOR(?, DOUBLE, 3)) FROM Sample.V ORDER BY (1)',
    "SELECT Name FROM Sample.Person WHERE FOR SOME %ELEMENT(Tags) (%VALUE = 'red')",
    'SELECT Name FROM %PARALLEL (SELECT Name FROM Sample.Person) UNION ALL %PARALLEL (SELECT Name FROM Sample.Pet)',
    'SELECT p.Name FROM %NOFLATTEN %FULL (SELECT Name FROM Sample.Person) AS p, %INORDER (Sample.Pet)',
    'SELECT XMLELEMENT("a", XMLATTRIBUTES(Name AS n), Age) FROM Sample.Person',
    "SELECT Name FROM Sample.Person WHERE Name LIKE 'a' ESCAPE ('!') OR City %INLIST ? SIZE ((10)) FETCH FIRST (5) ROWS ONLY",
    'SELECT CAST(a AS CHARACTER VARYING(5)), CONVERT(CHAR VARYING(5), b), CONVERT(INTEGER(4), c), CONVERT(DATETIME(3), d) FROM Sample.T',
  ])('takes what IRIS brings along for a read: %s', (sql) => {
    expect(classifyStatement(sql)).toMatchObject({ read: true });
  });

  it('is not fooled by comments or strings', () => {
    expect(classifyStatement("-- DELETE FROM t\nSELECT 'DROP TABLE x' FROM t")).toMatchObject({ read: true });
    expect(classifyStatement('/* SELECT */ DROP TABLE t')).toMatchObject({ read: false, keyword: 'DROP' });
    expect(stripSql("SELECT 'it''s' -- c")).toBe("SELECT ''");
    expect(placeholders("SELECT ? FROM t WHERE a = '?' AND b = ?")).toBe(2);
  });

  it('reads comments, strings and delimited names in one pass, left to right', () => {
    // An apostrophe in a comment opens no string.
    expect(classifyStatement("-- don't\nDELETE FROM t WHERE a = 'x'")).toMatchObject({
      read: false,
      keyword: 'DELETE',
    });
    expect(classifyStatement("/* it's */ UPDATE t SET a = 1")).toMatchObject({ keyword: 'UPDATE' });
    // `--` and `/*` in a string or a delimited name start no comment.
    expect(stripSql('SELECT \'--\' AS a, "/*" FROM t -- c')).toBe('SELECT \'\' AS a, "" FROM t');
    expect(classifyStatement('WITH "DELETE" AS (SELECT 1 AS a) SELECT a FROM "DELETE"')).toMatchObject({
      read: true,
    });
    expect(stripSql('SELECT "a""b", \'c\'\'d\' FROM t')).toBe('SELECT "", \'\' FROM t');
    expect(placeholders('SELECT "?" FROM t /* ? */ WHERE a = ? -- ?')).toBe(1);
    // An unclosed comment or literal runs to the end.
    expect(stripSql('SELECT 1 /* DELETE FROM t')).toBe('SELECT 1');
    expect(stripSql("SELECT 'x -- y")).toBe("SELECT ''");
  });

  it('has nothing to run in an empty text or one of comments only, and it is no read', () => {
    expect(classifyStatement('')).toEqual({ read: false, keyword: '' });
    expect(classifyStatement('  -- just a note\n/* and another */ ')).toEqual({ read: false, keyword: '' });
  });

  it('quotes a name as a delimited identifier, doubling its quotes', () => {
    expect(quoteIdentifier('Person')).toBe('"Person"');
    expect(quoteIdentifier('Order')).toBe('"Order"');
    expect(quoteIdentifier('a"b')).toBe('"a""b"');
  });
});

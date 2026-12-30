import { describe, expect, it } from 'vitest';
import { REDACTED } from '../redact';
import { hiddenNote, redactAnswer, redactText } from '../redactText';

describe('redactText: a text that holds secrets among other things', () => {
  const rest = `${REDACTED} (rest of the text hidden)`;

  it.each([
    // EnsLib.HTTP.OutboundAdapter: commas between headers, and a piece without a colon belongs to the one before.
    [
      'Content-Type:text/plain, Authorization:Basic cHJvYmU6aHVudGVyMg==,X-Api-Key:hunter2,Accept:text/plain,text/html',
      `Content-Type:text/plain, Authorization:${REDACTED},X-Api-Key:${REDACTED},Accept:text/plain,text/html`,
    ],
    ['Authorization: Digest a="b", c="d",Accept: x', `Authorization: ${REDACTED},Accept: x`],
    ['X-Functions-Key:hunter2,Accept:x', `X-Functions-Key:${REDACTED},Accept:x`],
    ['X-Api-Key:hunter2;def:hunter3,Accept:x', `X-Api-Key:${REDACTED},Accept:x`],
    [
      'Authorization: Bearer hunter2\nAccept: x\r\nCookie: sid=hunter3',
      `Authorization: ${REDACTED}\nAccept: x\r\nCookie: ${rest}`,
    ],
    // Connection attributes and addresses.
    ['user=probe;password=hunter7;loginTimeout=5', `user=probe;password=${REDACTED};loginTimeout=5`],
    [
      'user=probe; password = hunter7 ; loginTimeout = 5;',
      `user=probe; password = ${REDACTED}; loginTimeout = 5;`,
    ],
    ['Password="hunter6""hunter7";db=lab', `Password=${REDACTED};db=lab`],
    ["Pwd='hunter6''hunter7';db=lab", `Pwd=${REDACTED};db=lab`],
    ["Pwd='hunter6;x=hunter7';db=lab", `Pwd=${REDACTED};db=lab`],
    ['Driver={X};pwd={hunter6;x=hunter7}}hunter8};db=lab', `Driver={X};pwd=${REDACTED};db=lab`],
    [
      'jdbc:postgresql://db.test:5432/lab?user=probe&password=hunter6',
      `jdbc:postgresql://db.test:5432/lab?user=probe&password=${REDACTED}`,
    ],
    ['/v1/items?api_key=hunter3&page=2', `/v1/items?api_key=${REDACTED}&page=2`],
    ['https://probe:hun@ter@lab.test/x', `https://probe:${REDACTED}@lab.test/x`],
    ['https://probe:hun/ter@lab.test/x', `https://probe:${REDACTED}@lab.test/x`],
    // An email address for a user, and a password that looks like a port at first.
    ['https://me@corp.test:hunter2@lab.test/x', `https://me@corp.test:${REDACTED}@lab.test/x`],
    ['https://me@corp.test:2024/abc@lab.test/x', `https://me@corp.test:${REDACTED}@lab.test/x`],
    ['https://me:2024/abc@lab.test/x', `https://me:${REDACTED}@lab.test/x`],
    ['https://me:2024?abc@lab.example.com/x', `https://me:${REDACTED}@lab.example.com/x`],
    ['https://me:2024#abc@lab.example.com/x', `https://me:${REDACTED}@lab.example.com/x`],
    ['https://me:2024/@lab.test/x', `https://me:${REDACTED}@lab.test/x`],
    ['https://me:2024@lab.test/x', `https://me:${REDACTED}@lab.test/x`],
    [
      'jdbc:oracle:thin:me@corp.test/hunter2@lab.test:1521/x',
      `jdbc:oracle:thin:me@corp.test/${REDACTED}@lab.test:1521/x`,
    ],
    // In doubt more is hidden: this may be a port and a path, or a password.
    ['http://lab.test:8080/a@b', `http://lab.test:${REDACTED}@b`],
    ['jdbc:oracle:thin:scott/hunter2@//h:1521/svc', `jdbc:oracle:thin:scott/${REDACTED}@//h:1521/svc`],
    ['options=password=hunter2', `options=password=${REDACTED}`],
    // Command lines.
    ['curl --user a --password=hunter2 --max-time 5', `curl --user a --password=${rest}`],
    [
      'java -Djavax.net.ssl.keyStorePassword=hunter2 -Dx=y',
      `java -Djavax.net.ssl.keyStorePassword=${REDACTED} -Dx=y`,
    ],
    ['tool --password hunter2 --token "hunter 3" -v', `tool --password ${REDACTED} --token ${REDACTED} -v`],
    ['tool --password -v', 'tool --password -v'],
    [`tool -x it's --password hunter2 -v`, `tool -x it's --password ${REDACTED} -v`],
    ['token="x password=hunter2" and more', `token=${REDACTED} and more`],
    ['tool --password = hunter2', `tool --password = ${REDACTED}`],
    // Names of more than one word, and those that only a longer text has.
    ['Account Key=hunter2;x=y', `Account Key=${REDACTED};x=y`],
    ['basic.auth.user.info=a:hunter2\nx=y', `basic.auth.user.info=${REDACTED}\nx=y`],
    ['user=a;pass=hunter2;X-Amz-Signature=hunter3', `user=a;pass=${REDACTED};X-Amz-Signature=${REDACTED}`],
  ])('hides the secret in %s', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it.each([
    // Not the end of the value: the padding of a Base64 text looks like a pair.
    ['Authorization=Basic dXNlcjpwYXNz==,Accept=x', `Authorization=${REDACTED},Accept=x`],
    ['Authorization=Basic dXNlcjpwYXN= Accept=x', `Authorization=${rest}`],
    // As IRIS 2026.2 writes a host's address into its event log.
    [
      "Terminating Job 907 / 'Sql' with Status = ERROR <Ens>ErrGeneral: The JGService setting must be configured in order for this Adapter to work with a JDBC DSN : jdbc:postgresql://db.test:5432/lab?user=probe&password=hunter2, %QuitTask=",
      `Terminating Job 907 / 'Sql' with Status = ERROR <Ens>ErrGeneral: The JGService setting must be configured in order for this Adapter to work with a JDBC DSN : jdbc:postgresql://db.test:5432/lab?user=probe&password=${rest}`,
    ],
    ['tool --password "hunter2 -v', `tool --password ${rest}`],
    ['tool --password hunter2"hunter3 -v', `tool --password ${rest}`],
    ['a=1;token=x,password=hunter2 hunter3;b=2', `a=1;token=${rest}`],
    // Two kinds of list in one text, a quote or a brace that does not close, a text after the quote.
    ['password=hunter2,x=hunter3;db=lab', `password=${rest}`],
    ['password="hunter2;x=hunter3', `password=${rest}`],
    ['password={hunter2;x=hunter3', `password=${rest}`],
    ['password=hunter2=hunter3', `password=${rest}`],
    ['password = hunter2=hunter3', `password = ${rest}`],
    ['password=hunter2(x=hunter3', `password=${rest}`],
    ['password="hunter2"hunter3;db=lab', `password=${rest}`],
    ['a=b;password=hunter2,x=hunter3 y=hunter4', `a=b;password=${rest}`],
    ['the password: hunter2 was refused', `the password: ${rest}`],
    ['"Secret":{"a":"hunter2"},"b":"c"', `"Secret":${rest}`],
    ['X-Api-Key:hunter2;def:hunter3', `X-Api-Key:${rest}`],
  ])('takes for the secret whatever may belong to it: %s', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  it('changes nothing else in a JSON configuration: neither its layout nor a long number', () => {
    expect(
      redactText(
        '{ "id": 12345678901234567890,\n  "sasl.jaas.config":"x.PlainLoginModule required username=\\"probe\\" password=\\"hun\\\\\\"ter;4\\";",  "ssl.keystore.password":"hunter5","ssl.keystore.key":"hunter6", "ssl.truststore.location":"/keys/t.jks","acks":"all","pin":{"password":1234, "secret":""} }',
      ),
    ).toBe(
      `{ "id": 12345678901234567890,\n  "sasl.jaas.config":"x.PlainLoginModule required username=\\"probe\\" password=${REDACTED};",  "ssl.keystore.password":"${REDACTED}","ssl.keystore.key":"${REDACTED}", "ssl.truststore.location":"/keys/t.jks","acks":"all","pin":{"password":"${REDACTED}", "secret":""} }`,
    );
    expect(
      redactText('{"java.naming.security.principal":"cn=x","java.naming.security.credentials":"hunter2"}'),
    ).toBe(`{"java.naming.security.principal":"cn=x","java.naming.security.credentials":"${REDACTED}"}`);
  });

  it.each([
    [
      '{"headers":[{"name":"Authorization","value":"Bearer hunter2"},{"name":"Accept","value":"x"}]}',
      `{"headers":[{"name":"Authorization","value":"${REDACTED}"},{"name":"Accept","value":"x"}]}`,
    ],
    [
      '[{"value":["hunter2",3],"key":"api_key"}]',
      `[{"value":["${REDACTED}","${REDACTED}"],"key":"api_key"}]`,
    ],
    [
      '{"header":["Cookie","hunter2"],"argv":["x","--password","hunter3","-v"]}',
      `{"header":["Cookie","${REDACTED}"],"argv":["x","--password","${REDACTED}","-v"]}`,
    ],
  ])('reads the name/value lists of JSON: %s', (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  // As IRIS 2026.2 and 2026.3 wrote it, 30 December 2026; the named form and the exception by their source.
  const reason =
    'ERROR #6022: Gateway failed: DSN SQLConnect, with timeout of 15 failed:   SQLState: (00000) NativeError: [0] Message: [iODBC][Driver Manager]X: cannot open shared object file: No such file or directory\r\n.';
  const failed = (address: string, why = reason) =>
    `ERROR <Ens>ErrOutConnectFailed: ODBC Connect failed for ${address} with error ${why}`;
  const dsn = (password: string) => `Driver=X;Server=db.test;Uid=u;Pwd=${password}`;

  it.each([
    [failed(`'${dsn('hunter2')}' / ''`), failed(`'${dsn(REDACTED)}' / ''`)],
    [failed(`'Lab' (${dsn('hunter2')}) / 'LabLogin'`), failed(`'Lab' (${dsn(REDACTED)}) / 'LabLogin'`)],
    [
      failed(`'jdbc:postgresql://db.test:5432/lab?user=u&password=hunter2' / 'LabLogin'`),
      failed(`'jdbc:postgresql://db.test:5432/lab?user=u&password=${REDACTED}' / 'LabLogin'`),
    ],
    [
      `Exception occured while making JDBC connection '${dsn('hunter2')}' / '' : ${reason}`,
      `Exception occured while making JDBC connection '${dsn(REDACTED)}' / '' : ${reason}`,
    ],
    // The reason is read for secrets too.
    [
      failed(`'${dsn('hunter2')}' / ''`, 'no driver for Pwd=hunter2'),
      failed(`'${dsn(REDACTED)}' / ''`, `no driver for Pwd=${REDACTED}`),
    ],
    // A password that looks like the end of the address, as IRIS repeats it: the last such place counts.
    [failed(`'${dsn("hunter2' / '' with error hunter3")}' / ''`), failed(`'${dsn(rest)}' / ''`)],
    [failed(`'${dsn("hunter2' / '' : hunter3")}' / ''`), failed(`'${dsn(rest)}' / ''`)],
    [
      failed(`'Lab' (${dsn("hunter2) / 'x' with error hunter3")}) / 'LabLogin'`),
      failed(`'Lab' (${dsn(rest)}) / 'LabLogin'`),
    ],
    // No sentence of IRIS's, or one that is itself a part of the password.
    [dsn("hunter2' / '' with error hunter3"), dsn(rest)],
    [dsn("Connect failed for 'hunter2' / '' with error hunter3"), dsn(rest)],
    [`${dsn('hunter2')} ${failed("'x' / ''", 'hunter3')}`, dsn(rest)],
    // IRIS's third sentence ends with the address.
    [
      `ODBC Connect timeout period (5) expired for '${dsn("hunter2' / '' with error hunter3")}' / ''`,
      `ODBC Connect timeout period (5) expired for '${dsn(rest)}`,
    ],
  ])('keeps the reason why an SQL host cannot connect, and hides the password: %s', (text, expected) => {
    expect(redactText(text)).toBe(expected);
    expect(redactText(text)).not.toContain('hunter');
  });

  it('hides them too when the JSON is broken', () => {
    expect(redactText('{"client.id":"a","ssl.key.password":"hunter2",}')).toBe(
      `{"client.id":"a","ssl.key.password":${REDACTED},}`,
    );
    expect(redactText('{"password":\n"hunter2","a":"b",}')).toBe(`{"password":\n${REDACTED},"a":"b",}`);
    expect(redactText('{"c":"X required password=\\"hunter2\\";",}')).not.toContain('hunter2');
    expect(redactText('{\\"password\\":\\"hunter2\\",\\"a\\":\\"b\\"}')).not.toContain('hunter2');
  });

  it('leaves every other text as it is', () => {
    for (const text of [
      '',
      'lab.test',
      'Password:',
      'login:,Password: ',
      'password=;user=x',
      'password="";user=x',
      '{"acks": "all",  "retries": 3}',
      '["a", "b"]',
      '{not json',
      'access_type=offline,prompt=consent',
      'E=F,(R,X)=W,?R=RF',
      'selector?context={Ens.ContextSearch/DSNs}',
      'ssl.key.location=/keys/a.pem,token_type=Bearer',
      'EDIFACTService:ENS',
      "ConfigItem 'HL7.In.TCP' (EnsLib.HL7.Service.TCPService) started in job 1400",
      'ERROR <Ens>ErrTCPTerminatedReadTimeoutExpired: TCP Read timeout (30) expired waiting for terminator',
    ])
      expect(redactText(text)).toBe(text);
  });

  it('keeps an address in sight when only a named secret behind it holds the "@"', () => {
    for (const [shown, value] of [
      ['jdbc:postgresql://db.test:5432/app?user=me&password=*', 'ZZ1@ZZ2'],
      ['jdbc:mysql://db.test:3306/app?user=me&password=*', 'ZZ1@ZZ2'],
      ['jdbc:IRIS://db.test:1972/USER?user=me&password=*', 'ZZ1@ZZ2'],
      ['http://h.test:8080/x?api_key=*', 'ZZ1@ZZ2'],
      ['jdbc:x://db.test:5432/app;password=*;port=5', 'ZZ1@ZZ2'],
      ['jdbc:sqlserver://db.test:1433;databaseName=app;user=me;password=*', 'ZZ1'],
      [
        "JDBC Connect failed for 'jdbc:postgresql://db.test:5432/app?user=me&password=*",
        "ZZ1@ZZ2' / 'me' with error no route",
      ],
      ['https://me:*@h.test?password=*', 'ZZ1@ZZ2'],
      ['https://me:*@h.test?password=*&x=1', 'ZZ1@ZZ2'],
    ]) {
      const text = redactText(shown.replaceAll('*', () => value));
      expect(text, shown).not.toMatch(/ZZ\d/);
      expect(text.startsWith(shown.slice(0, shown.indexOf('*'))), text).toBe(true);
    }
  });

  it('hides digits and a semicolon with an "@" behind them, also when a named secret holds it', () => {
    // SQL Server's port, or the first half of a password that holds a pair itself: nothing tells them apart.
    for (const [text, shown] of [
      ['jdbc:sqlserver://db.test:1433;user=me;password=ZZ1(at)ZZ2;x=1', 'jdbc:sqlserver://db.test:*;x=1'],
      ['http://me:1234;password=x(at)h.test/x', 'http://me:*'],
      ['http://me:ZZ1;password=x(at)h.test/x', 'http://me:*'],
      ['http://me:1234;x(at)h.test/x', 'http://me:*@h.test/x'],
    ])
      expect(redactText(text.replace('(at)', '@'))).toBe(shown.replace('*', REDACTED));
  });

  it('shows no piece of a password in an address, whatever stands around it', () => {
    const pieces = ['QQA', 'QQB', 'QQC'];
    const marks = ['@', '/', ':', '='];
    const passwords = marks.flatMap((a) => [
      `QQA${a}QQB`,
      `20${a}QQA`,
      ...marks.flatMap((b) => [`QQA${a}QQB${b}QQC`, `20${a}QQA${b}QQB`]),
    ]);
    const starts = [
      ...['http://', 'jdbc:postgresql://'].flatMap((s) => [s, `${s}me:*@`, `${s}me@corp.test:*@`]),
      'jdbc:oracle:thin:@//',
      'jdbc:oracle:thin:me/*@',
      'jdbc:oracle:thin:me@corp.test/*@',
    ];
    const lists = [
      '*',
      '?password=*',
      '?user=me&password=*',
      '?api_key=*&x=1',
      '?user=me@corp.test&password=*&x=1',
      ';password=*;port=5',
      ',password=*',
      ';databaseName=app;user=me;password=*',
      ' --password *',
    ];
    const places = ['*', 'at * now', "JDBC Connect failed for '*' / 'me' with error refused", '{"url":"*"}'];
    let count = 0;
    for (const password of passwords)
      for (const start of starts)
        for (const port of ['', ':5432'])
          for (const path of ['', '/', '/app/a.b'])
            for (const list of lists)
              for (const place of places) {
                if (list === '*' && !start.includes('*')) continue;
                const address = `${start}h.test${port}${path}${list === '*' ? '' : list}`;
                const text = place.replace('*', () => address.replaceAll('*', () => password));
                const shown = redactText(text);
                if (pieces.some((piece) => shown.includes(piece))) expect(shown, text).toBe('');
                count += 1;
              }
    expect(count).toBeGreaterThan(50_000);
  }, 60_000);

  it('does not read a text to its end again for each of thousands of open braces', () => {
    const started = performance.now();
    for (const part of ['password={', 'password={}}', 'password={a}}; ']) {
      const shown = redactText(part.repeat(300_000 / part.length));
      expect(shown.startsWith(`password=${REDACTED}`), part).toBe(true);
    }
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it('reads a long text in a moment, whatever it is made of', () => {
    const started = performance.now();
    for (const part of [
      ' ',
      '; ',
      '-',
      '\\',
      'a ',
      'password=a ',
      'password=a;',
      'x="',
      '://a:',
      '://a:1/',
      '://a:1/@',
      '://a:1;password=b@c',
      '{"a":',
      'token ',
    ])
      redactText(`password=x ${part.repeat(64_000 / part.length)}`);
    for (const part of ["Connect failed for '", "' / '", "' / '' with error ", "' / 'password=x' : "])
      redactText(`Connect failed for 'password=x ${part.repeat(64_000 / part.length)}`);
    expect(performance.now() - started).toBeLessThan(3_000);
  });
});

describe('redactAnswer: what IRIS says about productions', () => {
  it('hides a setting named after a secret whole, also a number, and reads every other text', () => {
    const answer = {
      children: [
        { Name: 'ApiKey', Value: 'hunter2', DefaultValue: 'hunter1' },
        { Name: 'AccessToken', Value: 123456 },
        {
          Name: 'ExtraHeaders',
          Value: 'Accept:x,Authorization:hunter2',
          DefaultValue: 'Authorization:hunter1',
        },
        { Name: 'PoolSize', Value: 1, IsRequired: true },
      ],
      Items: [{ name: 'Token:In', itemId: '1', comment: 'password=hunter3' }],
      errors: [{ error: 'DSN : jdbc:x://h/lab?password=hunter6' }],
    };
    expect(redactAnswer(answer)).toEqual({
      children: [
        { Name: 'ApiKey', Value: REDACTED, DefaultValue: REDACTED },
        { Name: 'AccessToken', Value: REDACTED },
        {
          Name: 'ExtraHeaders',
          Value: `Accept:x,Authorization:${REDACTED}`,
          DefaultValue: `Authorization:${REDACTED}`,
        },
        { Name: 'PoolSize', Value: 1, IsRequired: true },
      ],
      Items: [{ name: 'Token:In', itemId: '1', comment: `password=${REDACTED}` }],
      errors: [{ error: `DSN : jdbc:x://h/lab?password=${REDACTED}` }],
    });
  });

  it('says how much is hidden, and when the rest of a text is', () => {
    expect(hiddenNote(['a', undefined])).toBeUndefined();
    expect(hiddenNote(undefined)).toBeUndefined();
    expect(hiddenNote([REDACTED, [`a=${REDACTED};b=${REDACTED}`]])).toMatch(
      /\(3 here\), also inside a longer text\.$/,
    );
    expect(hiddenNote(redactText('password="hunter2'))).toMatch(
      /\(1 here\).*it hides the rest of the text too\.$/,
    );
  });
});

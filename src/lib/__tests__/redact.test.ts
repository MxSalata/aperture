import { describe, expect, it } from 'vitest';
import {
  isSecretKey,
  redactCell,
  redactDeep,
  redactField,
  REDACTED,
  hiddenNote,
  redactAnswer,
  redactText,
} from '../redact';

describe('isSecretKey', () => {
  it('matches the secret vocabulary of the SysAdmin API', () => {
    for (const k of [
      'Password',
      'AdminPassword',
      'NewPassword',
      'LDAPSearchPassword',
      'PrivateKeyPassword',
      'ClientSecret',
      'Secret',
      'RSASecret',
      'KeyValueSecret',
      'WalletSecret',
      'InitialAccessToken',
      'CSRFToken',
      'AutheLoginToken',
      'AuthorizationKey',
      'HOTPKey',
      'PrivateKey',
      // OAuth / JWT payloads (POST /login and /refresh answers, OAuth2 client registration)
      'access_token',
      'refresh_token',
      'registration_access_token',
      'id_token',
    ])
      expect(isSecretKey(k), k).toBe(true);
  });

  it('matches what a developer calls a secret in a setting of a production host', () => {
    for (const k of [
      'AuthToken',
      'BearerToken',
      'SessionToken',
      'Token',
      'AccessKey',
      'AWSAccessKey',
      'AccountKey',
      'SharedKey',
      'SigningKey',
      'EncryptionKey',
      'AuthKey',
      'SubscriptionKey',
      'AuthTokenValue',
      'Pwd',
      'FTPPwd',
      'db_pwd',
    ])
      expect(isSecretKey(k), k).toBe(true);
  });

  it("hides of the settings of InterSystems' own hosts and adapters what is a secret, and no more", () => {
    // Of the 915 settings IRIS for Health 2026.2 comes with, the ones that sound like a secret.
    const settings = [
      ['WSSecurityPassword', 'ProxyAuthorization', 'PresignedUrl'],
      ['CredentialsFile', 'IncludeRequestKeyInHTTPHeader', 'InvalidTokenLogging', 'KeyFieldName'],
      ['KeyStoreCredentials', 'KeyStoreLocation', 'OAuth2AccessTokenPlacement', 'OAuth2JWTSubject'],
      ['PasswordPrompt', 'PrivateKeyCredentials', 'ProviderCredentialsFile'],
      ['RequireValidSAMLToken', 'SASLPrivateKeyFile', 'SFTPPassphraseCredentials', 'UsePassphrase'],
      ['UserNameToken', 'X509CertificateSign'],
    ];
    expect(settings.flat().filter(isSecretKey)).toEqual(settings[0]);
  });

  it('leaves configuration keys that merely mention a secret word', () => {
    for (const k of [
      'PasswordNeverExpires',
      'ChangePasswordPage',
      'PrivateKeyFile',
      'PrivateKeyType',
      'ClientSecretInterval',
      'RefreshTokenInterval',
      'JWTAccessTokenTimeout',
      'RevokeTokenClass',
      'TokenEndpoint',
      'AccessTokenIsJWT',
      'Name',
      'Key',
      'KeyLen',
      'access_token_signed_response_alg',
      'id_token_encrypted_response_enc',
      'access_token_encryption_alg_values_supported',
      // Which key or account it is, and where a token comes from
      'AccessKeyId',
      'EncryptionKeyID',
      'DBEncDefaultKeyID',
      'PublicKey',
      'SearchKey',
      'Credentials',
      'AuthTokenURL',
      'PwdFile',
    ])
      expect(isSecretKey(k), k).toBe(false);
  });
});

describe('redactField', () => {
  it('hides only non-empty strings under a secret key', () => {
    expect(redactField('Password', 'hunter2')).toBe(REDACTED);
    expect(redactField('Password', '')).toBe('');
    expect(redactField('ChangePassword', true)).toBe(true);
    expect(redactField('Description', 'hunter2')).toBe('hunter2');
  });
});

describe('redactDeep', () => {
  it('walks nested objects and arrays and counts what it hid', () => {
    const input = {
      Name: 'jdoe',
      Password: 'hunter2',
      ChangePassword: true,
      OAuth: [
        { ClientSecret: 'abc', ClientId: 'portal' },
        { ClientSecret: '', ClientId: 'x' },
      ],
      Nested: { Deep: { PrivateKeyPassword: 'pw', PrivateKeyFile: '/keys/a.pem' } },
    };
    const { value, count } = redactDeep(input);
    expect(count).toBe(3);
    expect(value.Password).toBe(REDACTED);
    expect(value.ChangePassword).toBe(true);
    expect(value.OAuth[0].ClientSecret).toBe(REDACTED);
    expect(value.OAuth[0].ClientId).toBe('portal');
    expect(value.OAuth[1].ClientSecret).toBe('');
    expect(value.Nested.Deep.PrivateKeyPassword).toBe(REDACTED);
    expect(value.Nested.Deep.PrivateKeyFile).toBe('/keys/a.pem');
    expect(input.Password, 'input is not mutated').toBe('hunter2');
  });

  it('redacts string arrays under a secret key', () => {
    const { value, count } = redactDeep({ Secrets: ['a', 'b'], Names: ['a'] });
    expect(value.Secrets).toEqual([REDACTED, REDACTED]);
    expect(value.Names).toEqual(['a']);
    expect(count).toBe(2);
  });

  it('hides every string inside an object held under a secret key', () => {
    const { value, count } = redactDeep({
      Secret: { username: 'svc', value: 'p@ss' },
      Name: 'wallet-entry',
    });
    expect(value.Secret).toEqual({ username: REDACTED, value: REDACTED });
    expect(value.Name).toBe('wallet-entry');
    expect(count).toBe(2);
  });

  it('hides the value of a name/value pair whose name is a secret word', () => {
    const { value } = redactDeep([
      { Name: 'password', Value: 'hunter2' },
      { Name: 'user', Value: 'jdoe' },
    ]);
    expect(value).toEqual([
      { Name: 'password', Value: REDACTED },
      { Name: 'user', Value: 'jdoe' },
    ]);
  });

  it('takes the key of a value read out of an object', () => {
    expect(redactDeep('hunter2', 'Password').value).toBe(REDACTED);
    expect(redactDeep({ value: 'x' }, 'WalletSecretConfig').value).toEqual({ value: REDACTED });
    expect(redactDeep('jdoe', 'Name').value).toBe('jdoe');
  });

  it('passes primitives through untouched', () => {
    expect(redactDeep(42)).toEqual({ value: 42, count: 0 });
    expect(redactDeep(null)).toEqual({ value: null, count: 0 });
  });
});

describe('settings that end in a secret word', () => {
  it('keeps the authorization server policy ReturnRefreshToken and still hides a refresh token', () => {
    expect(isSecretKey('ReturnRefreshToken')).toBe(false);
    expect(isSecretKey('refresh_token')).toBe(true);
    expect(isSecretKey('RefreshToken')).toBe(true);
  });
});

describe('name/value rows', () => {
  const setting = { Name: 'ApiKey', Value: 'hunter2', DefaultValue: 'hunter1', Category: 'Basic' };

  it('hide the value and the default value of a row named after a secret', () => {
    expect(redactDeep([setting]).value).toEqual([{ ...setting, Value: REDACTED, DefaultValue: REDACTED }]);
    expect(redactDeep([{ ...setting, Name: 'PoolSize' }]).count).toBe(0);
  });

  it('hide it in a single cell too', () => {
    expect(redactCell(setting, 'Value', setting.Value)).toBe(REDACTED);
    expect(redactCell(setting, 'DefaultValue', setting.DefaultValue)).toBe(REDACTED);
    expect(redactCell(setting, 'Name', setting.Name)).toBe('ApiKey');
    expect(redactCell(setting, 'Category', setting.Category)).toBe('Basic');
    // By its own name, as before, whatever the row is.
    expect(redactCell({ n: 1 }, 'ClientSecret', 's')).toBe(REDACTED);
    expect(redactCell({ Name: 'x' }, 'Value', 'plain')).toBe('plain');
    expect(redactCell(null, 'Value', 5)).toBe(5);
  });
});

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
      'http://lab.test:8080/a@b',
      'selector?context={Ens.ContextSearch/DSNs}',
      'ssl.key.location=/keys/a.pem,token_type=Bearer',
      'EDIFACTService:ENS',
      "ConfigItem 'HL7.In.TCP' (EnsLib.HL7.Service.TCPService) started in job 1400",
      'ERROR <Ens>ErrTCPTerminatedReadTimeoutExpired: TCP Read timeout (30) expired waiting for terminator',
    ])
      expect(redactText(text)).toBe(text);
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
      '{"a":',
      'token ',
    ])
      redactText(`password=x ${part.repeat(64_000 / part.length)}`);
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

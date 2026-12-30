import { describe, expect, it } from 'vitest';
import {
  isSecretKey,
  redactCell,
  redactDeep,
  redactField,
  REDACTED,
  redactSettings,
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

describe('redactText: a setting that is a longer text', () => {
  const hidden = (text: string) => redactText(text).text;

  it('hides the secret headers of ExtraHeaders, split as IRIS splits them', () => {
    // EnsLib.HTTP.OutboundAdapter: commas between headers, and a piece without a colon belongs to the one before.
    expect(
      redactText(
        'Content-Type:text/plain, Authorization:Basic cHJvYmU6aHVudGVyMg==,X-Api-Key:hunter2,Accept:text/plain,text/html',
      ),
    ).toEqual({
      text: `Content-Type:text/plain, Authorization:${REDACTED},X-Api-Key:${REDACTED},Accept:text/plain,text/html`,
      count: 2,
    });
    expect(hidden('Authorization: Digest a="b", c="d",Accept: x')).toBe(
      `Authorization: ${REDACTED},Accept: x`,
    );
    expect(hidden('X-Functions-Key:hunter2,Cookie:sid=1; theme=dark')).toBe(
      `X-Functions-Key:${REDACTED},Cookie:${REDACTED}`,
    );
  });

  it('hides the secrets of a JSON configuration, also those inside its strings', () => {
    const { text, count } = redactText(
      '{"security.protocol":"SASL_SSL","sasl.jaas.config":"org.apache.kafka.common.security.plain.PlainLoginModule required username=\\"probe\\" password=\\"hun\\\\\\"ter;4\\";","ssl.keystore.password":"hunter5","ssl.keystore.key":"hunter6","ssl.truststore.location":"/keys/t.jks","acks":"all","pin":{"password":1234}}',
    );
    expect(count).toBe(4);
    expect(JSON.parse(text)).toEqual({
      'security.protocol': 'SASL_SSL',
      'sasl.jaas.config': `org.apache.kafka.common.security.plain.PlainLoginModule required username="probe" password=${REDACTED};`,
      'ssl.keystore.password': REDACTED,
      'ssl.keystore.key': REDACTED,
      'ssl.truststore.location': '/keys/t.jks',
      acks: 'all',
      pin: { password: REDACTED },
    });
    expect(
      hidden('{"java.naming.security.principal":"cn=x","java.naming.security.credentials":"hunter2"}'),
    ).toBe(`{"java.naming.security.principal":"cn=x","java.naming.security.credentials":"${REDACTED}"}`);
  });

  it('hides them too when the JSON is broken', () => {
    expect(hidden('{"client.id":"a","ssl.key.password":"hunter2",}')).toBe(
      `{"client.id":"a","ssl.key.password":${REDACTED},}`,
    );
    expect(hidden('{"c":"X required password=\\"hunter2\\";",}')).not.toContain('hunter2');
  });

  it('hides them in connection attributes and in addresses', () => {
    expect(hidden('user=probe;password=hunter7;loginTimeout=5')).toBe(
      `user=probe;password=${REDACTED};loginTimeout=5`,
    );
    expect(hidden('jdbc:postgresql://db.test:5432/lab?user=probe&password=hunter6')).toBe(
      `jdbc:postgresql://db.test:5432/lab?user=probe&password=${REDACTED}`,
    );
    expect(hidden('/v1/items?api_key=hunter3&page=2')).toBe(`/v1/items?api_key=${REDACTED}&page=2`);
    expect(hidden('https://probe:hun@ter@lab.test/x')).toBe(`https://probe:${REDACTED}@lab.test/x`);
    expect(hidden('options=password=hunter2')).toBe(`options=password=${REDACTED}`);
  });

  it('leaves every other text as it is', () => {
    for (const text of [
      '',
      'lab.test',
      'Password:',
      'login:,Password: ',
      '{"acks": "all",  "retries": 3}',
      '["a", "b"]',
      '{not json',
      'access_type=offline,prompt=consent',
      'E=F,(R,X)=W,?R=RF',
      'http://lab.test:8080/a@b',
      'selector?context={Ens.ContextSearch/DSNs}',
      'ssl.key.location=/keys/a.pem,token_type=Bearer',
      'EDIFACTService:ENS',
    ])
      expect(redactText(text)).toEqual({ text, count: 0 });
  });

  it('reads the settings of a host: hidden whole by name, or in part', () => {
    const settings = [
      { Name: 'ApiKey', Value: 'hunter2', DefaultValue: 'hunter1' },
      { Name: 'ExtraHeaders', Value: 'Accept:x,Authorization:hunter2', DefaultValue: '' },
      { Name: 'PoolSize', Value: 1 },
    ];
    expect(redactSettings(settings)).toEqual({
      settings: [
        { Name: 'ApiKey', Value: REDACTED, DefaultValue: REDACTED },
        { Name: 'ExtraHeaders', Value: `Accept:x,Authorization:${REDACTED}`, DefaultValue: '' },
        { Name: 'PoolSize', Value: 1 },
      ],
      count: 3,
    });
  });
});

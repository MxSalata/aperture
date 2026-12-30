import { describe, expect, it } from 'vitest';
import { isSecretKey, redactCell, redactDeep, redactField, REDACTED } from '../redact';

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

describe('numbers and license keys', () => {
  it('hides a number under a secret name, or inside a secret object, and counts it', () => {
    const body = { WalletSecretConfig: { Secret: { user: 'x', pin: 482913, on: true } }, Port: 1972 };
    expect(redactDeep(body)).toEqual({
      value: { WalletSecretConfig: { Secret: { user: REDACTED, pin: REDACTED, on: true } }, Port: 1972 },
      count: 2,
    });
    expect(redactDeep({ Password: 1234, AccessTokenInterval: 60 })).toEqual({
      value: { Password: REDACTED, AccessTokenInterval: 60 },
      count: 1,
    });
    expect(redactField('Password', 1234)).toBe(REDACTED);
    expect(redactField('AccessTokenInterval', 60)).toBe(60);
  });

  it('leaves a number in a cell of a table as the page shows it, and nothing inside an object', () => {
    // `secrets` counts those of a wallet's collection; the others are columns of an SQL answer.
    for (const column of ['secrets', 'AccountKey', 'ACCOUNT_KEY', 'SecretCount', 'PasswordAgeDays'])
      expect(redactCell({ Name: 'Shop' }, column, 42), column).toBe(42);
    expect(redactCell({}, 'AccountKey', 'abc')).toBe(REDACTED);
    expect(redactCell({}, 'Secret', { pin: 4829, port: 1972 })).toEqual({ pin: REDACTED, port: REDACTED });
  });

  it('leaves a number that counts, dates or times something in sight', () => {
    const seen = {
      secrets: 3,
      TokenCount: 2,
      client_secret_expires_at: 0,
      PasswordExpirationDays: 90,
      InvalidPasswordLimit: 5,
      SecretPort: 1972,
      access_token_interval: 60,
      RefreshTokenInterval: 900,
    };
    expect(redactDeep(seen)).toEqual({ value: seen, count: 0 });
    for (const [key, value] of Object.entries(seen)) expect(redactField(key, value), key).toBe(value);
    const rows = [
      { Name: 'PasswordExpirationDays', Value: 90 },
      { Name: 'DbPassword', Value: 1234, DefaultValue: '' },
    ];
    expect(redactDeep(rows).value).toEqual([
      rows[0],
      { Name: 'DbPassword', Value: REDACTED, DefaultValue: '' },
    ]);
    expect(redactDeep({ access_token: 1234, PrivateKey: 5678, Tokens: [1] })).toEqual({
      value: { access_token: REDACTED, PrivateKey: REDACTED, Tokens: [1] },
      count: 2,
    });
  });

  it('hides the text of a license key file, whatever it stands under, and no other Key', () => {
    const text = '[License]\r\nLicenseCapacity=x\r\nAuthorizationKey=made-up\r\n';
    expect(redactDeep({ Key: text, Other: { Key: 'F1' } })).toEqual({
      value: { Key: REDACTED, Other: { Key: 'F1' } },
      count: 1,
    });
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

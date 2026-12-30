import { describe, expect, it } from 'vitest';
import { dirKey, joinDatabases, suggestDirectory } from '../useDatabases';

describe('database directories', () => {
  it('joins a configuration entry to its local database whatever the trailing separator or Windows case', () => {
    const rows = joinDatabases(
      [
        { Name: 'USER', Directory: 'C:\\InterSystems\\IRIS\\mgr\\user\\' },
        { Name: 'APP', Directory: '/usr/irissys/mgr/app' },
      ],
      [
        { Directory: 'c:\\intersystems\\iris\\mgr\\USER', Size: 11 },
        { Directory: '/usr/irissys/mgr/app/', Size: 22 },
      ],
    );
    expect(rows.map((r) => [r.Name, r.SizeMB])).toEqual([
      ['USER', 11],
      ['APP', 22],
    ]);
  });

  it('takes nothing of a local file for a database on another server, whatever its path', () => {
    const local = [{ Directory: '/usr/irissys/mgr/app/', Size: 22, Status: 'Dismounted' }];
    const far = { Name: 'FAR', Directory: '/usr/irissys/mgr/app/', Server: 'ECP1' };
    const names = (rows: ReturnType<typeof joinDatabases>) => rows.map((r) => [r.Name, r.SizeMB, r.Status]);
    expect(
      names(joinDatabases([far, { Name: 'APP', Directory: '/usr/irissys/mgr/app/', Server: '' }], local)),
    ).toEqual([
      ['FAR', undefined, undefined],
      ['APP', 22, 'Dismounted'],
    ]);
    // The local file is then in no configuration, and the list still has it.
    expect(names(joinDatabases([far], local))).toEqual([
      ['FAR', undefined, undefined],
      ['', 22, 'Dismounted'],
    ]);
  });

  it('keeps Unix paths case-sensitive', () => {
    expect(dirKey('/data/User/')).not.toBe(dirKey('/data/user'));
    expect(dirKey('C:\\Data\\User\\')).toBe(dirKey('c:/data/user'));
  });

  it('suggests a directory next to the existing databases, in the instance style', () => {
    expect(suggestDirectory([], 'MyApp', '/usr/irissys/mgr/user/')).toBe('/usr/irissys/mgr/myapp/');
    expect(suggestDirectory(['D:\\IRIS\\mgr\\irislib\\'], 'Hl7')).toBe('D:\\IRIS\\mgr\\hl7\\');
    expect(suggestDirectory([], 'X')).toBeUndefined();
  });
});

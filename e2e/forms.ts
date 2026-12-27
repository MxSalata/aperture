import { expect, type Locator, type Page } from '@playwright/test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Every form and button of the portal that writes with a body, clicked once. The same steps run
 * against the in-browser mock (write-forms.spec.ts) and a real IRIS (live/write-forms.spec.ts), so
 * a form cannot pass on the one and be refused by the other. They create objects named ApertureForm*
 * and delete them again.
 */
export interface FormsTarget {
  /** Opens a screen. The demo build routes by hash, the development server by path. */
  go: (path: string) => Promise<unknown>;
  /** The folder the instance keeps its databases in. */
  mgr: string;
  /** Text of a row of a process that may be suspended and terminated; none: those buttons are left alone. */
  pid?: string;
  live: boolean;
}

export const NAME = 'ApertureForm';
const DB = 'APERTUREFORM';

interface Write {
  op: string;
  status: number;
  text: string;
  /** What the body looks like: field names, null for a plain value, one item for a list. */
  body?: unknown;
}

function shape(value: unknown): unknown {
  if (Array.isArray(value)) return value.slice(0, 1).map(shape);
  if (typeof value !== 'object' || value === null) return null;
  const fields = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return Object.fromEntries(fields.map(([k, v]) => [k, shape(v)]));
}

const API = '/api/admin';

/**
 * Every write to the SysAdmin API the page has sent, with its answer. The mock answers from a service
 * worker, whose requests reach the test without their body, so the page tells it before it sends one.
 */
export function recordWrites(page: Page): Write[] {
  const writes: Write[] = [];
  const sent = new Map<string, string>();
  const opOf = (method: string, url: string) => {
    const path = new URL(url).pathname;
    return method === 'GET' || method === 'OPTIONS' || !path.includes(`${API}/v2/`)
      ? null
      : `${method} ${path.slice(path.indexOf(API) + API.length)}`;
  };
  void page.exposeFunction('noteWrite', (method: string, url: string, body: string) => {
    const op = opOf(method, url);
    if (op) sent.set(op, body);
  });
  void page.addInitScript(() => {
    type Noting = { noteWrite: (method: string, url: string, body: string) => Promise<void> };
    const send = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      if (request.method !== 'GET')
        await (window as unknown as Noting).noteWrite(
          request.method,
          request.url,
          await request.clone().text(),
        );
      return send(request);
    };
  });
  page.on('response', async (r) => {
    const op = opOf(r.request().method(), r.url());
    if (!op) return;
    const body = sent.get(op);
    const text = r.status() >= 400 ? await r.text().catch(() => '') : '';
    writes.push({ op, status: r.status(), text, ...(body ? { body: shape(JSON.parse(body)) } : {}) });
  });
  return writes;
}

/** The writes with a body that the source of the portal holds, as `POST /v2/…`. */
export function writesInSource(dir = 'src'): string[] {
  const found = new Set<string>();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) {
        if (f !== '__tests__' && f !== 'mocks') walk(p);
      } else if (/\.tsx?$/.test(f) && !f.endsWith('.d.ts'))
        for (const m of readFileSync(p, 'utf8').matchAll(/\.(POST|PUT)\(\s*'(\/v2\/[^']+)'/g))
          found.add(`${m[1]} ${m[2]}`);
    }
  };
  walk(dir);
  return [...found].sort();
}

export class Forms {
  readonly writes: Write[];
  constructor(
    readonly page: Page,
    readonly on: FormsTarget,
  ) {
    this.writes = recordWrites(page);
    // The notices of the writes before cover the buttons of a small window.
    void page.addInitScript(() =>
      addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent =
          '.mantine-Notifications-root, .mantine-Notifications-root * { pointer-events: none !important; }';
        document.head.append(style);
      }),
    );
    page.setDefaultTimeout(on.live ? 30_000 : 15_000);
  }

  /**
   * Runs the clicks and waits for the writes they must send, each accepted by the server.
   * `refused` names one whose refusal is right here (a licence key that is not one): even then the
   * server must have understood the body.
   */
  async sends(ops: string[], clicks: () => Promise<unknown>, refused: string[] = []) {
    const from = this.writes.length;
    await clicks();
    for (const op of ops) {
      await expect
        .poll(() => this.writes.slice(from).some((w) => w.op === op), { message: `${op} was sent` })
        .toBe(true);
      const { status, text } = this.writes.slice(from).find((w) => w.op === op)!;
      expect(text, `${op} answered ${status}`).not.toMatch(/ERROR #(40301|40307|40308|40309|40330|16003):/);
      if (!refused.includes(op)) expect(status, `${op}: ${text}`).toBeLessThan(300);
    }
  }

  dialog(title: string | RegExp): Locator {
    return this.page.getByRole('dialog', { name: title });
  }
  async button(name: string | RegExp, within: Locator | Page = this.page) {
    await within
      .getByRole('button', { name, exact: typeof name === 'string' })
      .first()
      .click();
  }
  async choose(within: Locator, label: string, option: string | RegExp) {
    const box = within.getByRole('textbox', { name: label, exact: true });
    await box.click();
    await this.page
      .getByRole('option', { name: option, exact: typeof option === 'string' })
      .first()
      .click();
  }
  async menu(button: string, item: string | RegExp) {
    await this.button(button);
    await this.page.getByRole('menuitem', { name: item, exact: typeof item === 'string' }).click();
  }
  /** The dialog that asks before an action, typing what it wants typed. */
  async confirm(title: string | RegExp, label: string, typed?: string, refused = false) {
    const d = this.dialog(title);
    if (typed) await d.getByRole('textbox').fill(typed);
    await this.button(label, d);
    if (!refused) await expect(d).toBeHidden({ timeout: 60_000 });
  }
  async apply(title: string | RegExp) {
    const d = this.dialog(title);
    const typed = d.getByLabel(/to confirm/);
    await expect(d.getByRole('button', { name: 'Apply changes' })).toBeVisible();
    if (await typed.isVisible()) await typed.fill('apply');
    await this.button('Apply changes', d);
    await expect(d).toBeHidden();
  }
  /** Filters the table and returns the row with this text; `exact`: the row with a cell of just that. */
  async row(text: string, exact = false): Promise<Locator> {
    const rows = this.page.locator('tbody tr');
    const row = (
      exact ? rows.filter({ has: this.page.getByText(text, { exact }) }) : rows.filter({ hasText: text })
    ).first();
    const search = this.page.getByPlaceholder(/Filter|Search/).first();
    await expect(rows.first()).toBeVisible();
    if (!(await row.isVisible()) && (await search.isVisible())) await search.fill(text);
    await expect(row).toBeVisible();
    return row;
  }

  /** The same Create a second time: refused before anything is sent. */
  async takenName(open: () => Promise<Locator>, op: string) {
    // Five notices at most are shown at a time, and the refusal would wait for those of the steps before.
    await this.page.evaluate(() => {
      for (const b of document.querySelectorAll<HTMLElement>('.mantine-Notification-closeButton')) b.click();
    });
    const from = this.writes.length;
    const d = await open();
    await this.button(/^(Create|Add)$/, d);
    await expect(this.page.getByText(/already exists\. Nothing was changed/).first()).toBeVisible();
    expect(this.writes.slice(from).map((w) => w.op)).not.toContain(op);
    await this.page.keyboard.press('Escape');
    await expect(d).toBeHidden();
  }

  async users() {
    await this.on.go('/security/users');
    const d = this.dialog('Create user');
    await this.sends(['POST /v2/security/user'], async () => {
      await this.button('Create user');
      await d.getByLabel('User name').fill(NAME);
      await d.getByLabel('Password', { exact: true }).fill('Form-Pass-1!');
      await d.getByLabel('Full name').fill('A form');
      await d.getByLabel('Comment').fill('one');
      await this.button('Create', d);
      await expect(d).toBeHidden();
    });
    await this.on.go(`/security/users/${NAME}`);
    await this.sends(['PUT /v2/security/user'], async () => {
      await this.button('Edit');
      const e = this.dialog(`Edit ${NAME}`);
      await e.getByLabel('Comment').fill('two');
      await this.button('Save', e);
      await this.apply(/Review changes/);
    });
    await this.sends(['POST /v2/security/user/password'], async () => {
      await this.menu('More', /Change password/);
      const e = this.dialog(/Change password/);
      await e.getByLabel('New password').fill('Form-Pass-2!');
      await e.getByLabel('Confirm').fill('Form-Pass-2!');
      await this.button('Change', e);
      await expect(e).toBeHidden();
    });
  }

  async deleteUser() {
    await this.on.go(`/security/users/${NAME}`);
    await this.sends(['DELETE /v2/security/user'], async () => {
      await this.menu('More', /Delete/);
      await this.confirm('Delete user', 'Delete', NAME);
    });
  }

  async sqlPrivileges() {
    await this.on.go(`/security/sql?namespace=USER&grantee=${NAME}`);
    const grants = this.page.getByRole('button', { name: 'Grant…' });
    await this.sends(['POST /v2/security/sql-privilege/grant'], async () => {
      await grants.first().click();
      const d = this.dialog(/Grant object privilege/);
      await d.getByLabel('Object (schema.name)').fill('Aperture.LogLine');
      await this.button('Grant', d);
      await expect(d).toBeHidden();
    });
    await this.sends(['POST /v2/security/sql-admin-privilege/grant'], async () => {
      await grants.nth(1).click();
      const d = this.dialog(/Grant admin privilege/);
      await this.button('Grant', d);
      await expect(d).toBeHidden();
    });
    const revoke = (text: string) =>
      this.button('Revoke', this.page.locator('tbody tr').filter({ hasText: text }).first());
    await this.sends(['POST /v2/security/sql-admin-privilege/revoke'], () => revoke('%CREATE_TABLE'));
    await this.sends(['POST /v2/security/sql-privilege/revoke'], async () => {
      await revoke('Aperture.LogLine');
      await this.confirm(/Revoke/, 'Revoke');
    });
  }

  async roles() {
    const open = async () => {
      await this.on.go('/security/roles');
      await this.button('Create role');
      const d = this.dialog('Create role');
      await d.getByLabel('Role name').fill(NAME);
      await d.getByLabel('Description').fill('a form');
      await d.getByRole('textbox', { name: 'Resources with permissions' }).fill('%DB_USER:RW');
      await this.page.keyboard.press('Enter');
      await d.getByLabel('Description').click();
      return d;
    };
    await this.sends(['PUT /v2/security/role'], async () => {
      const d = await open();
      await this.button('Create', d);
      await expect(d).toBeHidden();
    });
    await this.takenName(open, 'PUT /v2/security/role');
    await this.on.go(`/security/roles/${NAME}`);
    await this.sends(['PUT /v2/security/role'], async () => {
      await this.button('Edit');
      const d = this.dialog(`Edit ${NAME}`);
      await d.getByLabel('Description').fill('edited');
      await this.button('Save', d);
      await this.apply(/Review changes/);
    });
    await this.sends(['DELETE /v2/security/role'], async () => {
      await this.button('Delete');
      await this.confirm('Delete role', 'Delete', NAME);
    });
  }

  async resources() {
    const open = async () => {
      await this.on.go('/security/resources');
      await this.button('Create resource');
      const d = this.dialog('Create resource');
      await d.getByLabel('Name', { exact: true }).fill(NAME);
      await d.getByLabel('Description').fill('a form');
      await this.choose(d, 'Public permission', /^R\b/);
      return d;
    };
    await this.sends(['PUT /v2/security/resource'], async () => {
      const d = await open();
      await this.button('Create', d);
      await expect(d).toBeHidden();
    });
    await this.takenName(open, 'PUT /v2/security/resource');
    await this.sends(['PUT /v2/security/resource'], async () => {
      // A database's resource holds the name too.
      await this.button('Edit', await this.row(NAME, true));
      const d = this.dialog(`Edit ${NAME}`);
      await d.getByLabel('Description').fill('edited');
      await this.button('Save', d);
      await this.apply(/Review changes/);
    });
    await this.sends(['DELETE /v2/security/resource'], async () => {
      await this.button('Delete', await this.row(NAME, true));
      await this.confirm('Delete resource', 'Delete');
    });
  }

  async webApps() {
    const path = '/csp/apertureform';
    const open = async () => {
      await this.on.go('/security/web-apps');
      await this.button('Create application');
      const d = this.dialog('Create web application');
      await d.getByLabel('Name (URL path)').fill(path);
      return d;
    };
    await this.sends(['PUT /v2/web-app'], async () => {
      const d = await open();
      await this.button('Create', d);
      await expect(d).toBeHidden();
    });
    await this.takenName(open, 'PUT /v2/web-app');
    await this.on.go(`/security/web-apps/detail?name=${encodeURIComponent(path)}`);
    await this.sends(['PUT /v2/web-app'], async () => {
      await this.button('Edit');
      const d = this.dialog(/^Edit/);
      await d.getByLabel('Description').fill('edited');
      await this.button('Save', d);
      await this.apply(/Review changes/);
    });
    await this.sends(['DELETE /v2/web-app'], async () => {
      await this.button('Delete');
      await this.confirm('Delete web application', 'Delete', path);
    });
  }

  async tls() {
    const open = async () => {
      await this.on.go('/security/ssl');
      await this.button('Create configuration');
      const d = this.dialog('Create SSL configuration');
      await d.getByLabel('Name', { exact: true }).fill(NAME);
      return d;
    };
    await this.sends(['PUT /v2/security/ssl-configuration'], async () => {
      const d = await open();
      await this.button('Create', d);
      await expect(d).toBeHidden();
    });
    await this.takenName(open, 'PUT /v2/security/ssl-configuration');
    await this.sends(['PUT /v2/security/ssl-configuration'], async () => {
      await this.button('Edit', await this.row(NAME));
      const d = this.dialog(`Edit ${NAME}`);
      await d.getByLabel('Description').fill('edited');
      await this.button('Save', d);
      await this.apply(/Review changes/);
    });
    // Nothing listens on that port: a refusal is the right answer.
    const test = 'POST /v2/security/ssl-configuration/test';
    await this.sends(
      [test],
      async () => {
        await this.button('Test', await this.row(NAME));
        const d = this.dialog(`Test ${NAME}`);
        await d.getByLabel('Port').fill('9');
        await this.button('Connect', d);
      },
      [test],
    );
    await this.on.go('/security/roles');
    await this.on.go('/security/ssl');
    await this.sends(['DELETE /v2/security/ssl-configuration'], async () => {
      await this.button('Delete', await this.row(NAME));
      await this.confirm('Delete SSL configuration', 'Delete');
    });
  }

  async wallet() {
    const open = async () => {
      await this.on.go('/security/secrets');
      await this.button('Create collection');
      const d = this.dialog('Create wallet collection');
      await d.getByLabel('Name', { exact: true }).fill(NAME);
      return d;
    };
    await this.sends(['PUT /v2/wallet/collection'], async () => {
      const d = await open();
      await this.button('Create', d);
      await expect(d).toBeHidden();
    });
    await this.takenName(open, 'PUT /v2/wallet/collection');
    await this.sends(['PUT /v2/wallet/collection'], async () => {
      await this.button('Edit', await this.row(NAME));
      const d = this.dialog(`Edit ${NAME}`);
      await d.getByLabel('Resource required to use a secret').fill('%Admin_Secure:USE');
      await this.button('Save', d);
      await this.apply(/Review changes/);
    });
    const secret = async () => {
      await this.button('Add secret', await this.row(NAME));
      const d = this.dialog(/Add a secret/);
      await d.getByLabel('Secret name').fill('one');
      await d.getByLabel('Value 1').fill('not a real secret');
      return d;
    };
    await this.sends(['PUT /v2/wallet/secret'], async () => {
      const d = await secret();
      await this.button('Create', d);
      await expect(d).toBeHidden();
    });
    await this.takenName(secret, 'PUT /v2/wallet/secret');
    await this.button('Open', await this.row(NAME));
    const collection = this.page.getByRole('dialog').first();
    await this.sends(['PUT /v2/wallet/secret'], async () => {
      await this.button('Replace', collection);
      const d = this.dialog(/^Replace/);
      await d.getByLabel('Value 1').fill('another');
      await this.button('Replace', d);
      await expect(d).toBeHidden();
    });
    await this.sends(['DELETE /v2/wallet/secret'], async () => {
      await this.button('Delete secret', collection);
      await this.confirm('Delete wallet secret', 'Delete secret', 'one');
    });
    await this.on.go('/security/roles');
    await this.on.go('/security/secrets');
    await this.sends(['DELETE /v2/wallet/collection'], async () => {
      await this.button('Delete', await this.row(NAME));
      await this.confirm('Delete wallet collection', 'Delete collection', NAME);
    });
  }

  async services() {
    await this.on.go('/security/services');
    const service = '%Service_CallIn';
    // The switch, there and back, then the form, there and back.
    for (let i = 0; i < 2; i++)
      await this.sends(['PUT /v2/security/service'], async () => {
        const toggle = (await this.row(service)).getByRole('switch');
        const before = await toggle.isChecked();
        await toggle.click({ force: true });
        await expect(toggle).toBeChecked({ checked: !before });
      });
    for (let i = 0; i < 2; i++)
      await this.sends(['PUT /v2/security/service'], async () => {
        await this.button('Edit', await this.row(service));
        const d = this.dialog(`Edit ${service}`);
        await d.getByLabel('Enabled', { exact: true }).click();
        await this.button('Save', d);
        await this.apply(/Review changes/);
        await expect(d).toBeHidden();
      });
  }

  async audit() {
    await this.on.go('/security/audit');
    await this.page.getByRole('tab', { name: 'Events' }).click();
    const event = '%System/%System/JournalChange';
    for (let i = 0; i < 2; i++)
      await this.sends(['PUT /v2/security/audit/event'], async () => {
        const toggle = (await this.row(event)).getByRole('switch');
        const before = await toggle.isChecked();
        await toggle.click({ force: true });
        await expect(toggle).toBeChecked({ checked: !before });
      });
    await this.sends(['POST /v2/security/audit/event/clear-count'], async () => {
      await this.button('Clear counters', await this.row(event));
      await this.confirm('Clear counters', 'Clear');
    });
    await this.page.getByRole('tab', { name: 'Settings' }).click();
    const auditing = this.page.getByRole('tabpanel', { name: 'Settings' }).getByRole('switch');
    await expect(auditing).toBeChecked();
    await this.sends(['PUT /v2/security/audit/enabled'], async () => {
      await auditing.click({ force: true });
      await this.confirm('Switch auditing off', 'Switch off');
    });
    await expect(auditing).not.toBeChecked();
    await this.sends(['PUT /v2/security/audit/enabled'], () =>
      this.page.getByRole('tabpanel', { name: 'Settings' }).getByRole('switch').click({ force: true }),
    );
    await expect(auditing).toBeChecked();
    await this.sends(['POST /v2/security/audit/record/purge'], async () => {
      await this.button('Purge…');
      const d = this.page.getByRole('dialog', { name: 'Purge audit records' });
      await d.getByLabel(/^To/).fill('1990-01-01 00:00:00');
      await this.button('Purge', d);
      await this.page.getByLabel(/Type PURGE to confirm/).fill('PURGE');
      await this.page
        .getByRole('dialog', { name: 'Purge audit records' })
        .filter({ hasText: 'Type PURGE to confirm' })
        .getByRole('button', { name: 'Purge', exact: true })
        .click();
    });
    await this.page.getByRole('tab', { name: 'Audit log' }).click();
  }

  async tasks() {
    const manager = 'POST /v2/task/manager';
    await this.on.go('/tasks');
    await this.sends([`${manager}/suspend`], async () => {
      await this.button('Suspend');
      await this.confirm('Suspend the task manager', 'Suspend');
    });
    await this.sends([`${manager}/resume`], async () => {
      await this.button('Resume');
      await this.confirm('Resume the task manager', 'Resume');
    });
    const periods: [string, ((d: Locator) => Promise<unknown>)?][] = [
      ['Daily'],
      [
        'Weekly',
        async (d) => {
          await d.getByRole('textbox', { name: 'Days', exact: true }).press('ArrowDown');
          await this.page.getByRole('option', { name: 'Friday', exact: true }).click();
        },
      ],
      ['Monthly, on a date', (d) => d.getByLabel(/Day of the month/).fill('31')],
      ['Monthly, on a weekday', (d) => this.choose(d, 'Week', 'Last')],
      ['On demand'],
    ];
    for (const [i, [period, more]] of periods.entries())
      await this.sends(['POST /v2/task'], async () => {
        await this.button('New task');
        const d = this.dialog('New task');
        await d.getByLabel('Name', { exact: true }).fill(`${NAME}${i}`);
        await d.getByLabel('Task class', { exact: true }).fill('%SYS.Task.SwitchJournal');
        if (period !== 'Daily') await this.choose(d, 'Period', period);
        await more?.(d);
        await this.page.keyboard.press('Tab');
        await this.button('Create', d);
        await expect(d).toBeHidden();
      });
    for (const i of periods.keys()) {
      await this.on.go('/tasks');
      await (await this.row(`${NAME}${i}`)).click();
      await expect(this.page.getByRole('heading', { name: new RegExp(`${NAME}${i}`) })).toBeVisible();
      if (i === 0) {
        await this.sends(['POST /v2/task/suspend'], () => this.menu('More', 'Suspend schedule'));
        await this.sends(['POST /v2/task/resume'], () => this.menu('More', 'Resume schedule'));
        await this.sends(['POST /v2/task/run'], async () => {
          await this.menu('More', /Run at a specific time/);
          const d = this.dialog('Run once at');
          await d.getByLabel('Date and time').fill('2099-01-01 03:00:00');
          await this.button('Schedule', d);
          await expect(d).toBeHidden();
        });
        await this.sends(['POST /v2/task/run'], async () => {
          await this.button('Run now');
          await this.confirm(/^Run /, 'Run now');
        });
      }
      await this.sends(['DELETE /v2/task'], async () => {
        await this.menu('More', /Delete/);
        await this.confirm('Delete task', 'Delete');
      });
    }
  }

  async database() {
    const dir = `${this.on.mgr}apertureform/`;
    const open = async () => {
      await this.on.go('/databases');
      await this.button('Create database');
      const d = this.dialog('Create database');
      await d.getByLabel('Name', { exact: true }).fill(DB);
      await d.getByLabel('Initial size (MB)').click(); // leaving the name suggests a directory
      await expect(d.getByLabel('Directory')).not.toHaveValue('');
      await d.getByLabel('Directory').fill(dir);
      await d.getByLabel('Initial size (MB)').fill('5');
      return d;
    };
    await this.sends(['POST /v2/database-dir', 'PUT /v2/database'], async () => {
      const d = await open();
      await this.button('Create', d);
      await expect(d).toBeHidden({ timeout: 60_000 });
    });
    await this.takenName(open, 'POST /v2/database-dir');
    await this.on.go(`/databases/detail?dir=${encodeURIComponent(dir)}&name=${DB}`);
    await expect(this.page.getByText('File size')).toBeVisible({ timeout: 30_000 });
    const job = async (op: string, clicks: () => Promise<unknown>) => {
      await this.sends([op], clicks);
      const jobs = this.page.getByRole('dialog', { name: /Job Center/ });
      await expect(jobs).toBeVisible();
      await expect(jobs.getByText(/^(Running|Queued)$/)).toHaveCount(0, { timeout: 60_000 });
      await expect(jobs.getByText('Failed', { exact: true })).toHaveCount(0);
      await this.page.keyboard.press('Escape');
      await expect(jobs).toBeHidden();
    };
    const start = async (item: RegExp, title: string, label: string, value: string) => {
      await this.menu('Actions', item);
      const d = this.dialog(title);
      await d.getByLabel(label).fill(value);
      await this.button('Start', d);
      await expect(d).toBeHidden();
    };
    const base = 'POST /v2/database-dir';
    await job(`${base}/integrity-check`, () => this.menu('Actions', 'Integrity check'));
    await job(`${base}/compact`, () => start(/^Compact/, 'Compact database', 'Target free space', '1'));
    await job(`${base}/defragment`, () => this.menu('Actions', 'Defragment'));
    await job(`${base}/truncate`, async () => {
      await this.menu('Actions', 'Truncate');
      await this.confirm('Truncate database', 'Truncate');
    });
    await job(`${base}/modify-size`, () => start(/^Expand size/, 'Expand database', 'New size (MB)', '12'));
    await job(`${base}/expand-volume`, () =>
      start(/^Expand into new volume/, 'Expand into a new volume', 'Size of the new volume (MB)', '2'),
    );
    await this.sends(['PUT /v2/database-dir'], async () => {
      await this.menu('Actions', /Edit database settings/);
      const d = this.dialog('Edit database settings');
      await d.getByLabel(/^Expansion size/).fill('5');
      await this.button('Save', d);
      await this.apply('Review database settings');
      await expect(d).toBeHidden();
    });
    await this.sends(['PUT /v2/database'], async () => {
      await this.menu('Actions', /Edit configuration entry/);
      const d = this.dialog(/^Edit configuration/);
      await d.getByLabel('Mount required').click();
      await this.button('Save', d);
      await this.apply(/^Review configuration/);
      await expect(d).toBeHidden();
    });
    await this.sends([`${base}/dismount`], async () => {
      await this.menu('Actions', 'Dismount');
      await this.confirm('Dismount database', 'Dismount');
    });
    await this.on.go('/databases');
    await this.on.go(`/databases/detail?dir=${encodeURIComponent(dir)}&name=${DB}`);
    await this.sends([`${base}/mount`], () => this.menu('Actions', 'Mount'));
  }

  async namespace() {
    const open = async () => {
      await this.on.go('/namespaces');
      await this.button('Create namespace');
      const d = this.dialog('Create namespace');
      await d.getByLabel('Name', { exact: true }).fill(NAME);
      await this.choose(d, 'Globals database', DB);
      return d;
    };
    await this.sends(['PUT /v2/namespace'], async () => {
      const d = await open();
      await this.button('Create', d);
      await expect(d).toBeHidden({ timeout: 60_000 });
    });
    await this.takenName(open, 'PUT /v2/namespace');
    await this.on.go(`/namespaces/${DB}`);
    for (const [kind, name] of [
      ['Global', 'ApertureFormG'],
      ['Package', 'ApertureFormP'],
      ['Routine', 'ApertureFormR*'],
    ]) {
      await this.page.getByRole('tab', { name: `${kind} mappings` }).click();
      const panel = this.page.getByRole('tabpanel', { name: `${kind} mappings` });
      const add = async () => {
        await this.button('Add', panel);
        const d = this.dialog(new RegExp(`Add ${kind.toLowerCase()} mapping`));
        await d
          .getByLabel(new RegExp(`^${kind} name|^${kind}`))
          .first()
          .fill(name);
        await this.choose(d, 'Database', 'USER');
        return d;
      };
      const op = `PUT /v2/namespace/${kind.toLowerCase()}-mapping`;
      await this.sends([op], async () => {
        const d = await add();
        await this.button('Add', d);
        await expect(d).toBeHidden();
      });
      await this.takenName(add, op);
      await this.sends([op.replace('PUT', 'DELETE')], async () => {
        await this.button('Delete mapping', panel.locator('tbody tr').filter({ hasText: name }));
        await this.confirm('Delete mapping', 'Delete');
      });
    }
    await this.sends(['POST /v2/namespace/copy-mappings'], async () => {
      await this.menu('Actions', /Copy mappings/);
      const d = this.dialog(/^Copy mappings/);
      await this.choose(d, 'Source namespace', 'USER');
      await this.button('Copy', d);
      await expect(d).toBeHidden();
    });
    await this.sends(['POST /v2/namespace/enable-interop'], async () => {
      await this.menu('Actions', 'Enable interoperability');
      await this.confirm('Enable interoperability', 'Enable');
    });
    await expect
      .poll(
        async () => {
          await this.on.go('/jobs');
          return this.page.getByText(/^(Running|Queued)$/).count();
        },
        { timeout: 100_000, intervals: [2_000] },
      )
      .toBe(0);
    await this.on.go(`/namespaces/${DB}`);
    await this.sends(['DELETE /v2/namespace'], async () => {
      await this.menu('Actions', /Delete/);
      await this.confirm('Delete namespace', 'Delete', DB);
    });
  }

  /** The database, and on IRIS those that enabling interoperability made inside its directory: two on 2026.2, one on 2026.3. */
  async deleteDatabase() {
    const dir = `${this.on.mgr}apertureform/`;
    const all: [string, string][] = [[DB, dir]];
    await this.on.go('/databases');
    await this.row(DB);
    for (const suffix of ['ENSTEMP', 'SECONDARY'])
      if (await this.page.getByText(`${DB}${suffix}`, { exact: true }).count())
        all.unshift([`${DB}${suffix}`, `${dir}${`${DB}${suffix}`.toLowerCase()}/`]);
    for (const [name, where] of all) {
      await this.on.go(`/databases/detail?dir=${encodeURIComponent(where)}&name=${name}`);
      await this.sends(['DELETE /v2/database', 'DELETE /v2/database-dir'], async () => {
        await this.menu('Actions', /Delete/);
        await this.confirm('Delete database', 'Delete', name);
      });
    }
  }

  async journal() {
    await this.on.go('/journal');
    await this.sends(['POST /v2/journal/switch-file'], async () => {
      await this.button('Switch file');
      await this.confirm('Switch journal file', 'Switch');
    });
    await this.page.locator('tbody tr').nth(1).click();
    const file = this.page.getByRole('dialog').first();
    await this.sends(['POST /v2/journal/file/records'], () => this.button(/records/i, file));
    await this.sends(['POST /v2/journal/file/integrity-check'], () => this.button('Integrity check', file));
    await this.page.keyboard.press('Escape');
    await expect(file).toBeHidden();
    await this.on.go('/tasks');
    await this.on.go('/journal');
    await this.page.getByRole('tab', { name: 'Settings' }).click();
    const days = this.page.getByLabel('Days before purge');
    const old = await days.inputValue();
    for (const value of [String(Number(old) + 1), old])
      await this.sends(['PUT /v2/journal/settings'], async () => {
        await days.fill(value);
        await this.button('Save settings');
        await this.apply('Review journal settings');
      });
    // Refused where no other directory is configured, as in the image (ERROR #1142).
    const op = 'POST /v2/journal/switch-dir';
    await this.sends(
      [op],
      async () => {
        await this.button('Switch to alternate directory');
        await this.confirm('Switch journal directory', 'Switch', undefined, true);
      },
      [op],
    );
  }

  async processes() {
    await this.on.go('/processes');
    await this.sends(['POST /v2/process/broadcast'], async () => {
      await this.button('Broadcast message');
      const d = this.dialog(/^Broadcast/);
      await d.getByLabel('Message').fill('A test of the form');
      await this.button('Send', d);
    });
    if (!this.on.pid) return;
    await (await this.row(this.on.pid, true)).click();
    await this.sends(['POST /v2/process/suspend'], () => this.button('Suspend'));
    await this.sends(['POST /v2/process/resume'], () => this.button('Resume'));
    await this.sends(['POST /v2/process/terminate'], async () => {
      await this.button('Terminate');
      await this.confirm('Terminate process', 'Terminate');
    });
  }

  async license() {
    await this.on.go('/license');
    const key = '[ConfigFile]\nFileType=InterSystems IRIS License Key File\n';
    await this.button(/Activate key/);
    const d = this.dialog('Activate a license key');
    await d.getByLabel(/License key/).fill(key);
    const validate = 'POST /v2/license/key/validate';
    await this.sends([validate], () => this.button('Validate', d), [validate]);
    // A real instance keeps its own licence.
    if (this.on.live) return;
    await this.sends(['PUT /v2/license/key'], async () => {
      await this.button('Activate', d);
      await this.confirm('Activate this license key', 'Activate');
    });
  }

  /** Each different body the steps have sent, by operation (form-bodies.json). */
  bodies(): Record<string, { created?: true; body?: unknown }[]> {
    const out = new Map<string, Set<string>>();
    for (const { op, status, body } of this.writes) {
      if (!out.has(op)) out.set(op, new Set());
      out.get(op)!.add(JSON.stringify({ ...(status === 201 ? { created: true } : {}), body }));
    }
    const sorted = [...out].sort(([a], [b]) => (a < b ? -1 : 1));
    return Object.fromEntries(
      sorted.map(([op, all]) => [
        op,
        [...all].sort().map((t) => JSON.parse(t) as { created?: true; body?: unknown }),
      ]),
    );
  }

  /** The writes of the source that no step sent. */
  notSent(except: string[]): string[] {
    const sent = new Set(this.writes.map((w) => w.op));
    return writesInSource().filter((op) => !sent.has(op) && !except.includes(op));
  }
}

/** The steps in order: what one makes, a later one uses. */
export const STEPS = [
  'users',
  'sqlPrivileges',
  'deleteUser',
  'roles',
  'resources',
  'webApps',
  'tls',
  'wallet',
  'services',
  'audit',
  'tasks',
  'database',
  'namespace',
  'deleteDatabase',
  'journal',
  'processes',
  'license',
] as const;

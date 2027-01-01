<p align="center">
  <img src="https://raw.githubusercontent.com/MxSalata/aperture/main/docs/logo.png" width="96" alt="Aperture's mark, an iris diaphragm" />
</p>
<h1 align="center">Aperture</h1>
<p align="center"><b>A management portal for InterSystems IRIS, with no separate application server.</b></p>
<p align="center">See who loses what before you save, and find the log entries worded alike with IRIS Vector Search.</p>
<p align="center">
  <a href="https://github.com/MxSalata/aperture/actions/workflows/ci.yml"><img src="https://github.com/MxSalata/aperture/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/MxSalata/aperture/tags"><img src="https://img.shields.io/github/v/tag/MxSalata/aperture?label=version&color=0e7299" alt="Version" /></a>
  <a href="https://aperture.mxsalata.com/"><img src="https://img.shields.io/badge/online%20demo-try%20it-45acd1" alt="Online demo" /></a>
  <a href="https://github.com/MxSalata/aperture#docker"><img src="https://img.shields.io/badge/docker-ghcr.io%2Fmxsalata%2Faperture-2496ed?logo=docker&logoColor=white" alt="Docker image" /></a>
  <a href="https://github.com/MxSalata/aperture#ipm"><img src="https://img.shields.io/badge/IPM-iris--aperture-095c7c" alt="IPM package" /></a>
  <a href="https://github.com/MxSalata/aperture/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-lightgrey" alt="MIT licence" /></a>
</p>
<p align="center">
  <a href="https://aperture.mxsalata.com/"><b>Online demo</b></a> ·
  <a href="https://github.com/MxSalata/aperture#for-judges-two-minutes">For judges</a> ·
  <a href="https://github.com/MxSalata/aperture#why-aperture">Why Aperture</a> ·
  <a href="https://github.com/MxSalata/aperture#run-it-on-real-iris">Run it</a> ·
  <a href="https://github.com/MxSalata/aperture#architecture">Architecture</a> ·
  <a href="https://github.com/MxSalata/aperture#contest-technology-bonuses">Bonuses</a> ·
  <a href="https://github.com/MxSalata/aperture#verified-against-real-iris">Verification</a>
</p>
<p align="center">
  <a href="https://openexchange.intersystems.com/package/Aperture">Open Exchange</a> ·
  <a href="https://community.intersystems.com/post/aperture-management-portal-intersystems-iris-no-separate-application-server">The article</a> ·
  <a href="https://youtu.be/5U8rcPj7wJ4">The video</a> ·
  <a href="https://community.intersystems.com/post/20-places-where-sysadmin-api-specification-and-iris-disagree">The 20 spec findings</a> ·
  <a href="https://github.com/MxSalata/aperture/blob/main/CHANGELOG.md">What's new</a> ·
  <a href="https://github.com/MxSalata/aperture/releases">Releases</a>
</p>

![Aperture's dashboard](docs/screenshots/02-dashboard.png)

Aperture is an entry for the [InterSystems Programming Contest: Build Your Own Management Portal](https://openexchange.intersystems.com/contest/48). It is a set of static files that IRIS serves itself. Your browser calls IRIS's own [SysAdmin REST API](https://github.com/intersystems-community/sysadmin-api-specification) (`/api/admin`, 273 operations) directly, signed in as you, so IRIS checks your privileges on every call and audits your changes under your name. Since 1.4 it also runs interoperability productions, SQL and the FHIR servers of IRIS for Health, through the APIs IRIS's own tools use, again as you. The one thing that API cannot give you, the instance's log files, comes through a small read-only reader the IPM package adds, written in Embedded Python, with a wording index on IRIS Vector Search beside it.

## For judges: two minutes

1. **In your browser, nothing to install.** Open the [online demo](https://aperture.mxsalata.com/) and press **Try the demo**: a simulated IRIS 2026.2 runs inside the page, so change whatever you like.
   - Open **Health check**: sixteen read-only checks run with your own access, and every finding says what it means, what to do, shows its evidence and opens the screen that fixes it.
   - Open _Logs → Messages log_ (the reader asks for the password, `SYS`) and open an entry: it says how often that message was logged, and **Show similar entries** lists the entries worded like it, with when (IRIS Vector Search).
   - Open _Security → Users → jdoe_, remove a role and press Save: the review lists old → new and **who loses which privilege**.
   - Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd><kbd>K</kbd>), type `databases`, open `USER` and choose _Actions → Integrity check_: the `202 Accepted` lands in the **Job Center** with console output and progress.
   - Open _REST services_ and export an application's routes as a Postman collection or a `.http` file.
   - Open _Productions_ and `HL7.Production`: the failing host comes first; open it for its event log, stop and start it, and the page says what IRIS reports afterwards. Open _SQL_ (**Use it** gives the password) and run a query: each column shows its SQL type, and the notice above says IRIS does not audit the statements yet.
   - Sign out and sign in as `operator` / `SYS`: the security area disappears, and every disabled action names the resource it needs.
2. **On real IRIS, one command.** `docker run -d --name aperture -p 127.0.0.1:52773:52773 ghcr.io/mxsalata/aperture`, then http://localhost:52773/aperture/index.html as `_SYSTEM` / `SYS` ([more](https://github.com/MxSalata/aperture#docker)).
3. **On your own IRIS 2026.2.** `zpm "install iris-aperture"`, then `/aperture/index.html` on the instance's web server ([more](https://github.com/MxSalata/aperture#ipm)).
4. **Or watch it.** The [walkthrough on YouTube](https://youtu.be/5U8rcPj7wJ4) (19 minutes) runs all three and goes through every screen.

| Demo account | Password | Privileges | What it shows |
| --- | --- | --- | --- |
| `_SYSTEM` | `SYS` | everything | the whole portal |
| `operator` | `SYS` | `%Admin_Operate`, `%Admin_Task`, `%Admin_Journal` | security screens disappear, actions explain what they need |
| `auditor` | `SYS` | `%Admin_Secure` only | only the security area is usable |

The demo is Aperture itself, built with a mock of the whole API that runs in the browser (Mock Service Worker), seeded to look like a busy instance with interoperability productions, SQL tables, a FHIR server, tasks, journals, users and audit history. Writes change that in-memory instance; the same mock drives the unit and browser tests. Every real deployment also has a **Try the demo** button on its sign-in page.

## Why Aperture

- **You sign in as yourself.** No service account in the middle: `POST /login` gives you your own short-lived JWT, IRIS enforces your privileges on every call, and the changes you make through the SysAdmin API are audited under your name. SQL statements are audited only once IRIS's `%SQL` audit events are on, which IRIS ships off; the SQL screen says so and offers to switch them on. The portal reads what you may do (`GET /info`) and shows exactly that.
- **All 273 operations.** Hand-made screens for the daily work, and the API Explorer renders every operation from the OpenAPI document, so nothing in the API is out of reach.
- **Who loses what, before you save.** Every edit is reviewed old → new against a fresh read of the object. A user or role change lists every account it reaches with the privileges gained and lost, and a change that would leave nobody able to administer security is refused.
- **A health check that shows its work.** Sixteen deterministic, read-only checks (disks, databases, journal, backups, auditing, open services and applications, `%All` holders, certificates, tasks, the licence, severe log entries) run with your own access. Each finding says what it means and what to do, shows the fields it read and where, and opens the Aperture screen that fixes it; a check your account may not read is listed as not checked, with the privilege it needs. No invented score.
- **Productions you can start, stop and recover.** Every production of every namespace with its hosts, the failing ones first with their errors of the last 24 hours, and a host's event log, messages, queue, connections and settings. Starting or stopping a production or one of its hosts, and recovering a production that did not shut down cleanly, is confirmed, then read back, and the page says what IRIS reports now, since IRIS answers success to any request on that route.
- **SQL as yourself.** Queries in any namespace through the Atelier API (VS Code's), so IRIS applies your own SQL privileges: results with each column's SQL type, plans, the catalogue, the statements running now and the statement index. A statement that changes data is named (what it does, where, with no undo) and confirmed first, and refused in a read-only tab.
- **SQL statements in the audit log.** IRIS ships with its `%SQL` audit events off, so nothing records who changed what through SQL. The SQL screen says so, and an account with `%Admin_Secure:U` can switch change auditing on, and query auditing as a separate step, each confirmed and read back. The Health check reports it too.
- **FHIR servers of IRIS for Health.** Every FHIR server with what it stores, what its CapabilityStatement serves and its jobs; disable and enable, read back, and reset, decommission or delete after typing its URL. A server that answers a search without credentials is called out.
- **Every background job in one place.** `202 Accepted` answers become jobs by themselves; the Job Center follows them with console output, progress, pause, resume and cancel.
- **Every log, and the entries worded like it.** `messages.log`, `alerts.log`, `SystemMonitor.log` and every rotation (Ideas Portal DPI-I-966), read in bounded windows. **Similar entries** finds the entries worded like any of them with IRIS Vector Search: an HNSW index over hashed words, built in Embedded Python inside IRIS, with nothing sent anywhere else.
- **Requests you do not have to type.** Any REST application's routes, and any SysAdmin operation, export as a Postman collection, a `.http` file or curl (Ideas Portal DPI-I-813).
- **Disk space you can act on.** The databases screen shows how much of each disk behind the database files is free, as a share and as a size, and says when one is running low.
- **Tested on real IRIS.** 139 operations verified on IRIS for Health 2026.2, the production, SQL and FHIR screens checked in a browser against that instance, the API contract checked against IRIS Community 2026.2 on every push, and every screen audited for accessibility in five appearance modes ([details](https://github.com/MxSalata/aperture#verified-against-real-iris)).
- **Made for long sessions.** Light, Dark and Pastel themes and high contrast, a command palette, a navigation menu you arrange yourself, charts you choose, a colour per connection so production never looks like staging, and browser tabs you can make read-only.

|  |  |
| --- | --- |
| ![A production and its failing host](docs/screenshots/35-production.png) | ![SQL with column types](docs/screenshots/36-sql.png) |
| ![FHIR server](docs/screenshots/39-fhir-server.png) | ![SQL audit notice and switch-on](docs/screenshots/37-sql-audit.png) |
| ![Health check](docs/screenshots/33-health-check.png) | ![Messages log](docs/screenshots/29-messages-log.png) |
| ![Who loses what](docs/screenshots/24-who-loses-what.png) | ![Similar entries](docs/screenshots/31-similar-entries.png) |
| ![Job Center](docs/screenshots/05-job-center.png) | ![Databases and disk space](docs/screenshots/03-databases.png) |
| ![Request export](docs/screenshots/30-request-export.png) | ![API Explorer](docs/screenshots/11-explorer.png) |
| ![Pastel theme](docs/screenshots/32-pastel.png) | ![Dark theme](docs/screenshots/13-dark.png) |

<details>
<summary>More screenshots</summary>

|  |  |
| --- | --- |
| ![Productions](docs/screenshots/34-productions.png) | ![FHIR servers](docs/screenshots/38-fhir-servers.png) |
| ![Database detail](docs/screenshots/04-database-detail.png) | ![Processes](docs/screenshots/06-processes.png) |
| ![Audit](docs/screenshots/09-audit.png) | ![High contrast](docs/screenshots/19-high-contrast.png) |
| ![Mobile](docs/screenshots/15-mobile.png) | ![Host monitor](docs/screenshots/16-monitor.png) |
| ![Certificates](docs/screenshots/20-certificates.png) | ![Logs](docs/screenshots/21-logs.png) |
| ![Audit evidence](docs/screenshots/22-audit-evidence.png) | ![Change review](docs/screenshots/17-review.png) |
| ![REST services](docs/screenshots/23-rest-services.png) | ![Read-only tab](docs/screenshots/25-read-only.png) |
| ![Operator](docs/screenshots/14-operator.png) | ![Wallet](docs/screenshots/26-wallet.png) |
| ![OAuth 2.0](docs/screenshots/27-oauth.png) | ![Devices](docs/screenshots/28-devices.png) |
| ![Command palette](docs/screenshots/12-palette.png) | ![Users](docs/screenshots/08-users.png) |
| ![Namespace](docs/screenshots/07-namespace.png) | ![Journals](docs/screenshots/10-journal.png) |
| ![Activity](docs/screenshots/18-activity.png) | ![Sign-in](docs/screenshots/01-login.png) |

</details>

## The six contest areas

- **Web applications and REST APIs.** _Security → Web applications_ lists, shows, creates, edits and deletes them, JWT and CORS settings included, and the API Explorer has every `/v2/web-app*` operation. _REST services_ lists every REST application with the routes its dispatch class declares, from `/api/mgmnt`, exported as a Postman collection or a `.http` file or copied as curl (Ideas Portal DPI-I-813). Boundary: `/api/mgmnt` takes a password only, so a JWT session asks for it once and keeps it in the tab's memory.
- **Permission management.** Users, roles, resources, services and SQL privileges, with escalation-role sign-in. Every edit is reviewed field by field against a fresh read, a change to a role says who loses what, and one that would leave nobody able to administer security is refused. Boundary: the portal adds no privilege of its own; what the account cannot do stays visible and disabled, with the resource it needs.
- **Security and secrets.** TLS configurations with a connection test, X.509 credentials with their expiry, wallet collections and write-only secrets, OAuth 2.0 in its three roles, audit settings, and a notice on the SQL screen when IRIS does not audit the statements run there, with SQL change auditing one confirmed step away and query auditing a second; LDAP, MFT, encryption and the remaining OAuth writes in the API Explorer. Boundary: passwords, secrets, tokens and private keys are redacted before they are shown, copied or exported, and wallet secret values are never fetched.
- **Task management.** Tasks with their schedules, run now or at a time, suspend and resume, their history, the task manager daemon and the upcoming runs. Boundary: a task is read again after every change, and the page says when IRIS reports something else.
- **Operating system.** Dashboard, Host monitor (CPU, memory and disk from `/api/monitor`), processes, devices, locks, databases with the free space of their disks, namespaces, journals, the License screen and web sessions; ECP, external language servers and file-system access in the API Explorer. Boundary: host measurements come from IRIS's native monitor service, not from the SysAdmin API.
- **The logs.** `messages.log`, `alerts.log` and `SystemMonitor.log` with every rotation (Ideas Portal DPI-I-966), newest first, older windows on request, a severity filter, and **Similar entries** on any entry (IRIS Vector Search); the audit log, journal records, task history, a production host's event log, and this tab's own changes, where a security change can be matched to the audit record that proves it. Boundary: the SysAdmin API has no route for the log files, so the package's read-only reader (`/api/aperture`, Embedded Python) reads them in bounded windows; `^ERRORS` and the SQL Diagnostics log stay in the classic portal (running statements and the statement index are on the SQL screen).

Beyond the six areas, three screens of 1.4 to 1.6: _Interoperability → Productions_, _SQL_ (in Operations) and _Health → FHIR servers_.

Every screen and what it does, area by area: [docs/FEATURES.md](https://github.com/MxSalata/aperture/blob/main/docs/FEATURES.md).

## Run it on real IRIS

### Docker

#### The image

One container: the official IRIS Community 2026.2 image with Aperture installed in it through its IPM package ([why one image](https://github.com/MxSalata/aperture#why-one-image)), in one command:

```bash
docker run -d --name aperture -p 127.0.0.1:52773:52773 ghcr.io/mxsalata/aperture
```

Wait some seconds for IRIS to start, then open http://localhost:52773/aperture/index.html and sign in as `_SYSTEM` (or `SuperUser`) with `SYS`, the image's demonstration password. For anything but a try-out, give the container a password of its own with `-e IRIS_PASSWORD=...` (`SYS` itself counts as none): it becomes the password of the accounts people sign in with (`_SYSTEM`, `SuperUser`, `Admin` and the others that are enabled) at the container's first start, before IRIS opens a port, and a restart keeps any password changed in IRIS since. IRIS's rules apply: by default 3 to 255 letters, digits and punctuation. When IRIS refuses it, `SYS` does not stay in force: the accounts get a random password that nobody knows, the log says so (`docker logs aperture`), and a container started with a valid password sets it. `CSPSystem`, which holds no role and which only the Web Gateway inside the container signs in with, gets a random password instead of `SYS`; should the gateway not answer after that, the log says so and the container is unhealthy. (A Web Gateway of your own needs an account of its own, with a password you set in IRIS.) When the accounts cannot be changed at all, the container stops, rather than open its ports with `SYS`. To keep it running with a password of its own, use [Docker Compose](https://github.com/MxSalata/aperture#docker-compose).

The start takes `IRIS_PASSWORD` out of the environment of everything that runs in the container, so code in IRIS cannot read it there. Docker still knows it: `docker inspect` shows it, and every `docker exec` and health check is for its short life a process that has it, which code in IRIS could catch. With `docker run --init`, which this image does not need, Docker's own first process keeps it for good. To avoid that, put the password into a file and name that instead: `-e IRIS_PASSWORD_FILE=/run/secrets/iris_password -v "$PWD/iris_password:/run/secrets/iris_password:ro"` (its first line counts, and the container's user, uid 51773, has to be able to read it). Code in IRIS can read that file too while it holds the password, so empty it once the container is healthy (`: > iris_password`): a restart does not need it, but a new container without a durable directory does. A file that is missing, empty or in UTF-16, which Windows PowerShell 5 writes with `>`, counts as a refused password at the first start, never as `SYS`.

CI publishes the image only after checking it against the SysAdmin API: with a password set at start, across a restart, and with the demonstration password. `latest` and an immutable `main-<sha>` tag come from `main` (the version's tag once, when it is new), `edge` from a feature branch.

#### Docker Compose

The same image, set up to stay: a password of its own, and back after a reboot. Compose runs it as one service, IRIS with Aperture inside, whose own web server serves the portal and the APIs it calls on one port, 52773 ([why one image](https://github.com/MxSalata/aperture#why-one-image)).

If you ran the single command above, remove that container first, since both are named `aperture` and use port 52773: `docker rm -f aperture`.

Two files in a folder, with no clone and no build:

1. Make a folder for it and save [`docker-compose.yml`](https://github.com/MxSalata/aperture/blob/main/docker-compose.yml) there:

   ```bash
   mkdir aperture && cd aperture
   curl -fsSLO https://raw.githubusercontent.com/MxSalata/aperture/main/docker-compose.yml
   ```

2. Beside it, create a file named `.env` with the password of the instance's accounts (`_SYSTEM`, `SuperUser` and the image's others). IRIS's rules apply: by default 3 to 255 letters, digits and punctuation. With a password IRIS refuses, nobody can sign in, not even with `SYS`: change it here and run `docker compose up -d` again.

   ```ini
   IRIS_PASSWORD=choose-a-password
   # Optional: the address the ports are published on (0.0.0.0 for every interface)
   # APERTURE_BIND=127.0.0.1
   # Optional: the image tag, latest, a version such as 1.7.0, or edge
   # APERTURE_VERSION=latest
   ```

3. Start it, and wait until Compose reports it healthy (a minute or so the first time):

   ```bash
   docker compose up -d
   docker compose ps
   ```

4. Open http://localhost:52773/aperture/index.html and sign in as `_SYSTEM` with that password.

| To | Run |
| --- | --- |
| follow IRIS's console log (the password step says `Aperture image`) | `docker compose logs -f` |
| restart it (passwords changed in IRIS since are kept) | `docker compose restart` |
| update to the newest image (a fresh instance: see below) | `docker compose pull && docker compose up -d` |
| stop and remove it | `docker compose down` |

The instance lives in its container. It keeps its data across restarts, but not when the container is removed or replaced by an update, which starts again from the image and applies `IRIS_PASSWORD` afresh. That makes it a real IRIS to use Aperture on; to manage an IRIS you already run, install the package there with [IPM](https://github.com/MxSalata/aperture#ipm). What was made in the old container is gone: users, roles, databases, settings and the wording index. To keep them, leave the container and update the package inside it instead: `docker compose exec iris iris session IRIS -U USER`, then `zpm "repo -reset-defaults"` (the image's package manager starts without a registry) and `zpm "install iris-aperture"`. On a host with more than 20 CPU cores, see the [notes](https://github.com/MxSalata/aperture#notes).

<details>
<summary>What <code>docker-compose.yml</code> contains</summary>

```yaml
services:
  iris:
    image: ghcr.io/mxsalata/aperture:${APERTURE_VERSION:-latest}
    container_name: aperture
    command: --check-caps false --ISCAgent false
    # Back after a reboot or a crash, unless you stopped it yourself.
    restart: unless-stopped
    # IRIS shuts down cleanly on a stop, which can take longer than Docker's default 10 seconds.
    stop_grace_period: 60s
    environment:
      # The password of _SYSTEM, SuperUser and the image's other accounts, applied at the container's
      # first start (a restart keeps passwords changed in IRIS since; a new container applies it
      # again). Empty keeps the demonstration password SYS: set one for anything but a try-out.
      - IRIS_PASSWORD=${IRIS_PASSWORD:-}
    # Published on this machine only by default. IRIS's web server here speaks plain HTTP: to
    # reach it from other hosts, set IRIS_PASSWORD, put TLS in front and start with
    # APERTURE_BIND=0.0.0.0 (or a specific interface address).
    ports:
      - '${APERTURE_BIND:-127.0.0.1}:52773:52773'
      - '${APERTURE_BIND:-127.0.0.1}:1972:1972'
    # Unhealthy too when the published password SYS could not be switched off, or the web gateway does not answer.
    healthcheck:
      test:
        [
          'CMD-SHELL',
          'test ! -e /home/irisowner/aperture/.sys-password-in-force && iris qlist IRIS | grep -q running',
        ]
      interval: 10s
      timeout: 5s
      retries: 30
```

</details>

#### Why one image

Aperture ships as one image, IRIS and Aperture together, rather than a portal container beside a stock IRIS:

- **It is the official image plus the package.** `intersystems/iris-community:2026.2`, pinned by digest, with `iris-aperture` installed at build time by the package manager: the same installation as `zpm "install iris-aperture"` on an instance of your own.
- **Aperture has no server to run.** The portal is static files that IRIS's own web server serves; a container of Aperture's own would only be a web server in front of IRIS.
- **Part of Aperture lives inside IRIS.** The log reader (`/api/aperture`, Embedded Python), the wording index that IRIS Vector Search queries, and the installer's JWT settings for `/api/admin` are installed into IRIS: a container beside a stock IRIS could not provide them.
- **The browser needs one origin.** `/api/admin` sends no CORS headers, so the portal must come from IRIS itself or from a proxy in front of both; in one container there is nothing to proxy.
- **You run what CI checked.** The image is published only after it passes the checks against the SysAdmin API.

To put nginx in front (TLS, or several instances behind one address), build the two-container setup from the sources.

#### From the sources

With nginx serving the portal in front of IRIS:

```bash
git clone https://github.com/MxSalata/aperture.git
cd aperture
docker compose -f docker-compose.build.yml up --build
```

- http://localhost:8080 - Aperture behind nginx (proxies `/api/admin`, `/api/monitor`, `/api/mgmnt`, `/api/aperture`, `/api/atelier`, `/api/interop-editors` and `/csp/fhir-management/api` to IRIS, and of `/csp/healthshare` only what the FHIR screens read: same origin, so no CORS and no Basic-auth pop-ups; sends a Content-Security-Policy). A second instance that the same people administer goes behind the same nginx under a path prefix (`/iris-b`, the pattern is documented in [`docker/nginx/default.conf.template`](https://github.com/MxSalata/aperture/blob/main/docker/nginx/default.conf.template)) and gets a connection profile with that prefix as its base URL. Do not put instances with different administrators behind one address: whoever controls one of them can act as an administrator who opens a link to it. Give each a host name or a port of its own
- http://localhost:52773/aperture/index.html - Aperture served by IRIS itself (the committed `www/` build, refreshed with `npm run build:www`)
- Sign in as `_SYSTEM` with `IRIS_PASSWORD` from `.env`, or with `SYS` when none is set.

The `iris` service is built from [`docker/iris/Dockerfile`](https://github.com/MxSalata/aperture/blob/main/docker/iris/Dockerfile) on top of `intersystems/iris-community:2026.2`, pinned by digest (`sha256:cd2ebcab…50bdaa`, Build 221U). The portal image pins `node:22-alpine` and `nginx:1.31-alpine` by digest, and CI pins every GitHub Action to a commit. At build time [`docker/iris/init.script`](https://github.com/MxSalata/aperture/blob/main/docker/iris/init.script) fetches the InterSystems Package Manager from the community registry (installer 0.10.9, checked against its SHA-256) and installs Aperture through its own IPM package (`zpm "load"` of [`module.xml`](https://github.com/MxSalata/aperture/blob/main/module.xml)): the built portal is copied into the instance's manager directory (`mgr/aperture/`), the `/aperture` web application is created, the `/api/aperture` log reader ([`Aperture.API`](https://github.com/MxSalata/aperture/blob/main/ipm/cls/Aperture/API.cls) over [`Aperture.Logs`](https://github.com/MxSalata/aperture/blob/main/ipm/cls/Aperture/Logs.cls), Embedded Python) is created, and [`Aperture.Installer`](https://github.com/MxSalata/aperture/blob/main/ipm/cls/Aperture/Installer.cls), also Embedded Python, enables `/api/admin` with password + JWT authentication. The build log ends with the installer's readiness report; you can print it again at any time:

```bash
docker exec aperture iris session IRIS -U USER "##class(Aperture.Installer).Doctor()"   # aperture-iris when built from the sources
```

#### Notes

- **More than 20 CPU cores.** IRIS Community stops at start-up with _Invalid Community Edition license, may have exceeded core limit_ (reported by the IRIS Atrium entry). Give the container 20 cores at most: `docker run --cpuset-cpus=0-19 ...`, or with Compose a `docker-compose.override.yml` next to the compose file: `services: { iris: { cpuset: "0-19" } }`.
- **Other machines.** The ports are published on `127.0.0.1` only by default. To use Aperture from other machines, set `IRIS_PASSWORD`, put TLS in front (nginx and IRIS's web server speak plain HTTP), then start with `APERTURE_BIND=0.0.0.0`.
- **The address.** IRIS's built-in web server needs the file name: a bare `/aperture/` answers 404.
- **IRIS for Health.** IRIS for Health Community 2026.2 is tested too, against a real instance ([evidence](https://github.com/MxSalata/aperture/tree/main/docs/verification/2026-09-23-irishealth-2026.2)), and the FHIR servers screens need it: to build on it, put `IRIS_IMAGE=containers.intersystems.com/intersystems/irishealth-community:2026.2@sha256:7c06b6b3d950bc25f3e353b0a65db0c4045f251fb9103eade63514302b662cf3` in a `.env` file next to `docker-compose.build.yml`.

### IPM

This needs IRIS 2026.2 or later and the [InterSystems Package Manager](https://github.com/intersystems/ipm). In the IRIS terminal, in the namespace where IPM is installed, usually `USER`:

```objectscript
zpm "install iris-aperture"
```

If it answers that no repositories are configured, as a new IPM does, run `zpm "repo -reset-defaults"` once and repeat it. Then open `http://<host>:52773/aperture/index.html` and sign in with an account of that IRIS. On a new IRIS, `_SYSTEM` has to change its default password first, and until then Aperture's sign-in fails: sign in once at `http://<host>:52773/csp/sys/UtilHome.csp`, which asks for a new one.

To remove it, empty the wording index and uninstall, in the same namespace: `Do ##class(Aperture.LogIndex).Drop()`, then `zpm "uninstall iris-aperture"`.

The package copies the pre-built portal (`www/`) into the instance's manager directory (`mgr/aperture/`, which durable %SYS keeps across container updates), creates the `/aperture` web application and the `/api/aperture` log reader (a read-only `%CSP.REST` class over an Embedded Python file reader, needs `%Admin_Operate:USE`) with its wording index (`Aperture.LogLine`, a `%Library.Vector` column under an HNSW index, the package's only tables), and runs [`Aperture.Installer`](https://github.com/MxSalata/aperture/blob/main/ipm/cls/Aperture/Installer.cls), an Embedded Python class that enables `/api/admin` with password and JWT authentication and prints a readiness report (IRIS version, JWT availability, the API's authentication settings, the portal's files, the log reader and the log files it can read, and whether `/api/interop-editors` takes the session's token for the Productions screens). From a checkout, `zpm "load /path/to/aperture"` installs the same package; `##class(Aperture.Installer).Doctor()` prints the report again.

### Requirements on the IRIS side

- IRIS or IRIS for Health **2026.2+** with the `/api/admin` web application. Aperture speaks SysAdmin API v2, which ships with 2026.2; IRIS 2026.1 serves only v1 (every `/v2` path answers 404) and older releases have no SysAdmin API, so sign-in there stops with an explanation. Sign-in uses JWT and falls back to HTTP Basic when `/login` is unavailable (for example with JWT authentication switched off on `/api/admin`).
- The account needs at least one `%Admin_*` privilege (`GET /info` refuses everyone else).
- _Logs → Messages log_ reads the log files through the package's own `/api/aperture` web application (created by `zpm "install"`, `zpm "load"` and the Docker image; password authentication, `%Admin_Operate:USE`). On an instance without the package that screen says so and everything else works.
- _Productions_ uses `/api/interop-editors` (IRIS 2023.1+) with the session's token: the web application must be enabled and, for a JWT session, take JWT and share `/api/admin`'s by-ID group (the readiness report checks both). What it shows and allows follows the interoperability privileges IRIS reports for the account there: reading event logs, messages and queues, and both run privileges to start, stop or recover.
- _SQL_ uses `/api/atelier` (enabled), which takes a password only (a JWT session asks for it once), and the account needs `%Development:USE`; IRIS then applies the account's own SQL privileges. Switching SQL auditing on needs `%Admin_Secure:U`.
- _FHIR servers_ needs IRIS for Health or Health Connect, whose `/csp/fhir-management/api` takes the session's token; on IRIS the screen says the API is not there.
- The portal must be served from the same origin as the API it talks to: `/api/admin/v2` sends no CORS headers, by design (InterSystems, in the contest announcement thread, 22 September 2026), so a browser cannot call it across origins whatever the web application's allow-list says. The three supported topologies are all same-origin: nginx in front of IRIS (compose), the `/aperture` web application served by IRIS itself (IPM), and the Vite dev server's proxy. Further instances go behind the same nginx under a path prefix.

### Development

```bash
npm install
cp .env.example .env           # VITE_IRIS_URL=http://localhost:52773
npm run dev                    # http://localhost:5173, /api/admin proxied to IRIS
```

Other scripts:

| Script | What it does |
| --- | --- |
| `npm run build` | type-check + production build (`dist/`, browser routing, for nginx) |
| `npm run build:www` | build for IRIS-hosted deployment (`www/`, relative URLs + hash routing) |
| `npm run build:demo` | build the online demo (`dist-demo/`, in-browser mock) |
| `npm test` | Vitest unit tests (client, auth, privileges, async jobs, spec index) |
| `npm run test:e2e` | Playwright end-to-end tests against the demo build, with axe-core WCAG 2.1 AA audits |
| `npm run smoke` | walks the main screens in headless Chromium and refreshes `docs/screenshots/` |
| `npm run verify:live` | conformance check of a real instance (`IRIS_URL`, `IRIS_USER`, `IRIS_PASSWORD`), the log reader included, saves JSON evidence |
| `npm run test:live` | the browser tests in `e2e/live/` against a real instance (`IRIS_URL`, `IRIS_USER`, `IRIS_PASSWORD`); tests that change it run only with `LIVE_MUTATE=1` |
| `npm run gen:api` | regenerate `src/api/schema.d.ts` and the operation index from `spec/mainspec_v2.json` |

## Architecture

![Aperture's architecture: the browser loads the portal from IRIS and calls its APIs as the signed-in user](docs/architecture.png)

| Endpoint | What Aperture uses it for |
| --- | --- |
| `/aperture` | the portal's static files, served by IRIS (or by nginx, or by Cloudflare for the demo) |
| `/api/admin` | SysAdmin API v2: administration, sign-in (JWT, or HTTP Basic where JWT is off) and the account's privileges |
| `/api/monitor` | host CPU, memory and disk, licence use and the interoperability metrics |
| `/api/mgmnt` | the instance's REST applications and the routes their dispatch classes declare |
| `/csp/fhir-management/api` | FHIR servers of IRIS for Health: what they store and serve, enable, disable, reset, decommission, delete; packages (InterSystems' FHIR Server Management API, with the session's own token) |
| `/csp/healthshare/<namespace>/fhir/<version>` | a FHIR server's own CapabilityStatement (`/metadata`) and one anonymous search that says whether it is open to anyone; only these, GET only and without credentials, are proxied |
| `/api/atelier` | SQL: queries, plans, the catalogue, running statements and the statement index, as the signed-in account (password only; the account needs `%Development:USE`) |
| `/api/interop-editors` | interoperability productions: their state, hosts, event logs, messages and queues (the API of IRIS's own Interoperability UI, with the session's own token) |
| `/api/aperture` | the package's own read-only log reader and wording index (Embedded Python, IRIS Vector Search) |

The portal and the APIs share an origin (the SysAdmin API sends no CORS headers, by design), so the same build is served by IRIS itself, behind nginx, or by the Vite dev server's proxy; the demo swaps the network for the in-browser mock. More in [docs/ARCHITECTURE.md](https://github.com/MxSalata/aperture/blob/main/docs/ARCHITECTURE.md).

<details>
<summary>How the client works</summary>

- **Typed client.** `openapi-typescript` turns `spec/mainspec_v2.json` into `src/api/schema.d.ts`; `openapi-fetch` gives compile-time checked paths, query parameters, bodies and responses for every operation.
- **Envelope handling.** `call()` / `result()` unwrap `{ status: { Errors, summary }, console, result }` and turn any non-2xx into an `ApiError` carrying the server's summary and console lines.
- **Authentication.** `POST /login` → JWT access + refresh tokens (IRIS 2026.2+). A fetch middleware adds the bearer header, refreshes proactively before expiry and once more on a 401, then retries the request with its original body; a retry IRIS refuses too ends the session at once. If `/login` does not exist, the client falls back to HTTP Basic. Escalation roles are supported via the `role` field of `/login`.
- **Asynchronous operations.** The same middleware watches for `202 Accepted`, parses the `Location` header (`/v2/async-result?id=…`) and registers a job. The Job Center polls until `Finished | Failed | Canceled`, shows `Console`, `Result` and `ProgressCurrent/ProgressTotal`, and invalidates cached queries when a job completes.
- **Privileges.** `GET /info` reports the user's `%Admin_*` permissions. Navigation, the command palette and every page header use them; unknown resources (older servers) stay optimistic.
- **Spec-driven Explorer.** A build step (`scripts/build-spec-index.mjs`) extracts a compact index (method, path, group, privileges, parameters, async flag); the full document is lazy-loaded only when the Explorer needs schemas to build forms and examples. The same index and schemas produce the requests other tools take: `src/lib/requestExport.ts` writes a Postman collection (format v2.1), a `.http` file or a curl command from any list of generated requests, whether they come from the SysAdmin document (`features/explorer/requests.ts`) or from a REST application's Swagger 2.0 (`api/mgmnt.ts`); the password stays in the browser and body secrets are redacted.
- **Log reader.** The SysAdmin API has no route for the instance's log files, so the IPM package adds one of its own: `/api/aperture`, a read-only `%CSP.REST` class (`ipm/cls/Aperture/API.cls`) over an Embedded Python file reader (`Logs.cls`). It catalogues `messages.log` (wherever `ConsoleFile` puts it), `alerts.log`, `SystemMonitor.log` and their rotations, and answers windows of whole lines of at most 256 KiB ending at a byte offset, so a client pages backwards at constant cost whatever the file's size; a file is named by its catalogue id, never by a path, and every route needs `%Admin_Operate:USE`. The browser parses the lines (`src/lib/messagesLog.ts`); the mock serves generated files so the demo has them too. `GET /logs/similar` only reads: before it searches, the portal brings the wording index up to date with `POST /logs/index`, whose refreshes run one at a time.
- **Demo / tests.** The MSW handlers in `src/mocks` implement the API against an in-memory instance, including JWT issuance, privilege enforcement, 202 tasks with progress, and a spec-driven fallback for every operation without a hand-written handler. The same handlers run in the browser (demo) and in Node (Vitest, Playwright).

</details>

## Security

- **Only your own tokens.** The portal holds the tokens IRIS gave you, in the browser tab's sessionStorage for the tab's life, and ends the session as soon as IRIS refuses them. The password a JWT session gives for the applications that take a password only (the log reader, REST services and SQL) stays in the tab's memory.
- **A small footprint on the instance.** At run time the package writes nothing but its own wording index, two tables in its namespace; the log reader only reads, in bounded windows, the files IRIS itself writes. At install time it creates its two web applications and enables password and JWT authentication on `/api/admin`: review that before installing on an existing instance.
- **No script but the portal's own.** Every page carries a Content-Security-Policy, as a header behind nginx and in the page itself when IRIS serves it, that admits scripts from the portal's own origin only, and calls to it only. That origin holds the portal's files and what IRIS answers behind the same address, so with several instances behind one nginx it is only as safe as each of them: "From the sources" above says when that is all right. The nginx here gives what IRIS answers a policy of its own, under which an answer that is opened as a page runs no script. An instance behind it can still set cookies for the address, for one.
- **Run it behind TLS.** IRIS's web server and the nginx here speak plain HTTP.

## Contest technology bonuses

| Bonus | Where to see it |
| --- | --- |
| Community Opportunity ideas | [DPI-I-966](https://ideas.intersystems.com/ideas/DPI-I-966): every rotated `messages.log` readable in the portal (Logs → Messages log). [DPI-I-813](https://ideas.intersystems.com/ideas/DPI-I-813): requests generated from OpenAPI for Postman, VS Code and curl (REST services → Export; API Explorer) |
| Embedded Python | [`Aperture.Installer`](https://github.com/MxSalata/aperture/blob/main/ipm/cls/Aperture/Installer.cls) (configures `/api/admin`, prints the readiness report), [`Aperture.Logs`](https://github.com/MxSalata/aperture/blob/main/ipm/cls/Aperture/Logs.cls) (the log reader), [`Aperture.LogIndex`](https://github.com/MxSalata/aperture/blob/main/ipm/cls/Aperture/LogIndex.cls) and [`aperture_vectors.py`](https://github.com/MxSalata/aperture/blob/main/ipm/python/lib/aperture_vectors.py) (the wording index) |
| Vector Search | [`Aperture.LogLine`](https://github.com/MxSalata/aperture/blob/main/ipm/cls/Aperture/LogLine.cls): a `%Library.Vector` of 256 doubles under a `%SQL.Index.HNSW` index; `/api/aperture/logs/similar` ranks with `VECTOR_COSINE` (Logs → Messages log: open an entry) |
| Docker | `ghcr.io/mxsalata/aperture`, [`docker-compose.yml`](https://github.com/MxSalata/aperture/blob/main/docker-compose.yml), [`docker-compose.build.yml`](https://github.com/MxSalata/aperture/blob/main/docker-compose.build.yml) |
| IPM | `zpm "install iris-aperture"` ([`module.xml`](https://github.com/MxSalata/aperture/blob/main/module.xml)) |
| Online demo | https://aperture.mxsalata.com/ |
| Articles | [Aperture: a management portal for InterSystems IRIS, with no separate application server](https://community.intersystems.com/post/aperture-management-portal-intersystems-iris-no-separate-application-server) and [20 places where the SysAdmin API specification and IRIS disagree](https://community.intersystems.com/post/20-places-where-sysadmin-api-specification-and-iris-disagree), on the Developer Community |
| YouTube video | [Aperture: a Management Portal for InterSystems IRIS on the SysAdmin REST API](https://youtu.be/5U8rcPj7wJ4): the online demo, the IPM install on IRIS for Health 2026.2 and the Docker image, then every screen |
| First-time contribution | The author's first InterSystems programming contest (the Newcomer badge on the contest page) |

## Ideas Portal ideas Aperture implements

Two ideas with the "Community Opportunity" status on the [InterSystems Ideas Portal](https://ideas.intersystems.com) are implemented here; each is one screen away in the demo.

- **[DPI-I-966 Option to show older message.log in IRIS SMP](https://ideas.intersystems.com/ideas/DPI-I-966).** The idea: "It would be nice that we could choose in SMP portal to display any `messages.old_*` file"; today that takes a remote desktop session to the server. In Aperture, _Logs → Messages log_: the package's log reader (`/api/aperture`, Embedded Python) catalogues `messages.log`, `alerts.log`, `SystemMonitor.log` and every rotation IRIS or an administrator leaves beside them (`messages.old_20260412_1`, `messages.log.1`, `messages_20260412.log`), newest first, and a rotation reads exactly like the current file: windows of whole lines, newest first, older on request, the same severity filter. Verified on IRIS Community 2026.2 in CI (`verify-iris`).
- **[DPI-I-813 Make REST API Debugger for VSCode Recognise Open API Spec](https://ideas.intersystems.com/ideas/DPI-I-813).** The idea: requests should come from the OpenAPI description instead of being typed field by field, and be importable into Postman; it is written for the VS Code ObjectScript extension's REST debugger. In Aperture, every REST application's routes (_REST services → Export_) and every SysAdmin operation (_API Explorer → Export_, and "Request for curl, VS Code and Postman" under each operation) become ready requests: method, path, path and query parameters with their types, examples and required flags, an example body from the schema, the privileges needed. They are saved as a Postman collection (format v2.1, one folder per group, Basic auth from variables), as a `.http` file the VS Code REST Client extension and JetBrains IDEs run, or copied as curl. The password is never written into a file, and secret values in a body are redacted.

## Verified against real IRIS

- **On IRIS for Health 2026.2** (Build 221U), [docs/COVERAGE.md](https://github.com/MxSalata/aperture/blob/main/docs/COVERAGE.md) accounts for every one of the 273 operations: 139 verified on that instance (every read that had an object to read, and each write with its evidence, undone after its check); a hand-made screen calls 139 as well, a different set with more writes in it, and the online demo answers 173. Every screen of 1.0.1 was walked as an administrator and as an operator, from a browser in another time zone ([evidence](https://github.com/MxSalata/aperture/tree/main/docs/verification)); the Productions, SQL and FHIR servers screens were checked as an administrator (below).
- **On IRIS Community 2026.2, in CI, on every push:** the `verify-iris` job builds the image (Aperture installed by `zpm "load"` of its `module.xml`, the Embedded Python installer), starts it and runs [`scripts/live-check.mjs`](https://github.com/MxSalata/aperture/blob/main/scripts/live-check.mjs): JWT sign-in and refresh, `/info`, list shapes, the error envelope, a full `202` round trip, the portal served at `/aperture/index.html`, the log reader and a similar-entries query on the wording index. It checks the image with a password set at start and with the demonstration one before publishing it.
- **Productions, SQL and FHIR, on IRIS for Health 2026.2, 18 and 19 October 2026:** the answers of `/api/interop-editors` are recorded in [docs/verification/2026-10-18-irishealth-2026.2](https://github.com/MxSalata/aperture/tree/main/docs/verification/2026-10-18-irishealth-2026.2), whose README describes what `/api/atelier` and `/csp/fhir-management/api` answered, and the browser tests [`e2e/live/productions.spec.ts`](https://github.com/MxSalata/aperture/blob/main/e2e/live/productions.spec.ts), [`sql.spec.ts`](https://github.com/MxSalata/aperture/blob/main/e2e/live/sql.spec.ts) and [`fhir.spec.ts`](https://github.com/MxSalata/aperture/blob/main/e2e/live/fhir.spec.ts) passed there on 19 October, their @mutate tests included: a host stopped and started, a table created, written, read and dropped, the FHIR server disabled and enabled, each read back. With `DynamicStatementDML` and `DynamicStatementDDL` on, IRIS wrote that table's `CREATE TABLE`, `INSERT` and `DROP TABLE` to its audit log under the signed-in account. Screenshots of the SQL and FHIR servers screens on that instance, the SQL audit notice included, and the write-up of those runs: [docs/verification/2026-10-19-irishealth-2026.2](https://github.com/MxSalata/aperture/tree/main/docs/verification/2026-10-19-irishealth-2026.2).
- **Everywhere else:** `npm run verify:live` runs the same check against your instance ([docs/VERIFICATION.md](https://github.com/MxSalata/aperture/blob/main/docs/VERIFICATION.md)); the answers of real instances are also the second oracle of the mock's contract test.

## What it does not do yet

- Mirroring, ECP, LDAP, MFT, encryption, external language servers and file-system access are reachable through the API Explorer rather than hand-made screens.
- Globals and classes are outside Aperture, and `^ERRORS` stays in the classic Management Portal. SQL runs through the Atelier API (the SQL screen); there is no query builder.
- Interoperability productions can be read (hosts, errors, event logs, messages, queues), started, stopped and recovered, but not edited: no production editor, rule or DTL editor.
- FHIR servers are not created and FHIR packages not loaded from Aperture: those stay in IRIS for Health's own pages.
- Similar entries match wording, not meaning: two messages that describe one fault in different words are not paired.
- The log reader and the wording index need the IPM package (or the Docker image); without them the Messages log says so and everything else works.

## Spec findings

Implementing the whole specification against real instances turned up 20 places where it and IRIS 2026.2 disagree: fields with another name or type, a row limit that returns half of what was asked, an operation served at another path, a finished task whose second read raises an alert on the instance. Each is in [docs/SPEC_FINDINGS.md](https://github.com/MxSalata/aperture/blob/main/docs/SPEC_FINDINGS.md) with its evidence, and Aperture handles all of them. They are also published, with the evidence, as [20 places where the SysAdmin API specification and IRIS disagree](https://community.intersystems.com/post/20-places-where-sysadmin-api-specification-and-iris-disagree) on the Developer Community.

## Documentation

| File | Purpose |
| --- | --- |
| [docs/FEATURES.md](https://github.com/MxSalata/aperture/blob/main/docs/FEATURES.md) | every screen, area by area, and where it lives in the code |
| [docs/SPEC_FINDINGS.md](https://github.com/MxSalata/aperture/blob/main/docs/SPEC_FINDINGS.md) | the 20 places where the specification and IRIS 2026.2 disagree, with their evidence |
| [docs/ARCHITECTURE.md](https://github.com/MxSalata/aperture/blob/main/docs/ARCHITECTURE.md) | how the layers fit: typed client, auth, async jobs, privileges, mock, deployment |
| [docs/COVERAGE.md](https://github.com/MxSalata/aperture/blob/main/docs/COVERAGE.md) | all 273 operations: the screen that calls each, what a real IRIS for Health instance answered (139 verified), and what the demo answers |
| [docs/VERIFICATION.md](https://github.com/MxSalata/aperture/blob/main/docs/VERIFICATION.md) | the conformance check against a real instance, and how to run it against yours |
| [docs/verification/](https://github.com/MxSalata/aperture/tree/main/docs/verification) | recorded answers of real IRIS 2026.2 instances, one folder per run, the evidence for the spec findings and for the production, SQL and FHIR screens |
| [e2e/live/](https://github.com/MxSalata/aperture/tree/main/e2e/live) | browser tests of the screens against a real instance (`npm run test:live`) |
| [CHANGELOG.md](https://github.com/MxSalata/aperture/blob/main/CHANGELOG.md) | what changed, and why |

## Tech stack

React 19 · TypeScript 5.9 · Vite 7 · Mantine 8 (+ charts, spotlight, notifications, modals) · TanStack Query 5 · TanStack Table 9 · React Router 7 · zustand · openapi-typescript / openapi-fetch · Mock Service Worker 2 · Vitest 5 · Playwright · nginx · IPM · ObjectScript (`%CSP.REST`, `%Persistent`) · Embedded Python (installer, log reader, wording index) · IRIS's Atelier, Interoperability and FHIR Server Management APIs · IRIS Vector Search (`%Library.Vector`, `%SQL.Index.HNSW`, `VECTOR_COSINE`)

## License

MIT, see [LICENSE](https://github.com/MxSalata/aperture/blob/main/LICENSE).

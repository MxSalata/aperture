# Changelog

## 1.7.7 - Your password from the first moment, and sessions that hold (1 January 2027)

**The Docker image**

- **With `IRIS_PASSWORD` set, the demonstration password `SYS` no longer works for a moment at a container's first start.** IRIS opened
  its ports one to three seconds before the image had changed the passwords, and in that time `SYS` signed in as an administrator. Now
  the accounts have their password before any port answers, which makes a first start about five seconds longer. If that step cannot run,
  the container stops and says why. Data of an older version and of a container that was killed are covered too.
- **The password no longer stays in the environment of IRIS's processes,** where an account that may run code in IRIS could read it.
  `docker inspect` still shows `IRIS_PASSWORD`, and so does, for a moment, every `docker exec` and health check. `IRIS_PASSWORD_FILE` takes
  the password from a file instead; the README says what each of the two leaves in sight.
- When one account refuses the password, a restart no longer sets it again on the accounts that had taken it, which undid a password
  changed in IRIS since.
- **Behind nginx, an answer that comes from IRIS can no longer run as a page of the portal.** Where several instances stand behind one
  nginx, this makes it harder for one to act in the name of another. They are still for the case that the same people administer them.
- If you changed the nginx template or the image's start, compare yours with the new one.

**Sessions**

- **A page loaded twice within half a second keeps its session.** When the session's token was just being renewed, the second load ended
  it with "Your session expired". After a longer pause a reload can take up to half a second more.
- **A renewal of the session that gets no answer no longer signs you out.** The page says that the instance did not answer, and the next
  request asks again. If IRIS had renewed the session after all, it is ended on both sides.

**Safety**

- **A SELECT that calls a stored function without naming its schema is asked about,** and refused in a read-only tab, as one that names
  it already was. So is an `EXPLAIN STAT` of one: IRIS runs the statement for its figures.
- **The Activity screen shows only your own account's audit records as the evidence of a change,** and no longer a record of somebody
  reading the audit log.
- A name in a link that is very long, or encoded many times over, is refused at once. It could hold the tab for a quarter of a minute.
- The description of a REST service whose schemas refer to themselves, or name a large example many times over, no longer freezes the
  tab. Its example body shows such a schema once, and stops there.
- The SQL screen's recent statements keep none that names a secret in any part of a name, such as `UserPassword` or `ApiKey`. Until now
  only the word `PASSWORD` by itself and `IDENTIFIED BY` counted.

**Dependencies:** @tanstack/react-query 5.108.11, @tanstack/react-table 9.3.8; in GitHub's checks actions/setup-node 7.2.0.

## 1.7.6 - Secrets in productions stay hidden, and easier first steps (30 December 2026)

**Productions**

- **Passwords, tokens and keys are hidden in what IRIS says about a production.** A password, token or key stood in clear when it was part of
  a longer setting, such as `ExtraHeaders`, `ProducerConfig`, `ConsumerConfig`, `ConnectionAttributes`, a command line or an
  address like `https://user:password@host`, because the setting's name does not say that it holds one. IRIS also repeats such an
  address in its error texts, so a host's event log and the last error in the list of hosts showed it as well, and so did the CSV
  files of all three. Now everything IRIS answers about productions passes one filter before the page shows, exports or records
  it: settings, event logs, comments and error messages.
- Only the secret is hidden; the rest of the text stays, and the page says how many it hid. Where nothing says for certain where a
  secret ends, Aperture hides the rest of that text with it and says so there. A secret under a name Aperture does not know as
  one, under none, or in XML, is still shown. The _Logs_, _SQL_ and _Audit_ screens and the Health check's log entries show what
  IRIS holds as it is.
- CSV files of settings, event logs or hosts exported with an older version may hold a secret in clear.
- **On IRIS 2026.3, stopping or starting a host** worked, but the page said that it did not reach IRIS. It says what became of
  the host now.

**Health check**

- **It reports a database that is dismounted, or read-only without being one of IRIS's libraries or in a mirror.** It looked for
  this in two fields that IRIS's list of databases does not have, so on a real IRIS it never found one; only the demo's did.
- A database on another server no longer gets the size and the limits of a local one with the same path, here and in the list of
  databases.
- It no longer warns that `USER` and `ENSLIB` are not mounted at startup: IRIS mounts them by itself, and the setting counts on
  cluster systems only.
- That the system monitor is not running is advice now, not a warning, since IRIS 2026.2 and 2026.3 report this also while it
  runs. It says where to look for certain, and the dashboard says "Reported stopped".

**Security**

- **A crafted link cannot lead a request out of its API.** A name in a link, such as a production's, could hold `..` beside an
  encoded slash. Where several instances stand behind one proxy, opening such a link sent the session's token or password to
  another of them. Now nothing is sent, and the page says why. This holds for productions, FHIR servers, SQL, the logs, the
  descriptions of REST services and the SysAdmin API; in requests exported for other tools, `..` before a `?` or `#` goes too.
- **Several instances behind one nginx** are for the case that the same people administer them all. To the browser they are one
  site, so whoever controls one can act as an administrator who opens a link to it. The README and the nginx template say so now;
  instances with different administrators each need a host name or a port of their own.
- The texts about the read-only tab say that it still brings Aperture's own index of log entries up to date.
- Numbers inside a secret object, such as a PIN in a wallet secret, are hidden like texts, and so is the text of a license key
  file.
- In a CSV file, a text that begins with a negative number and goes on as a formula after a line break gets its apostrophe.
- A line of `messages.log` with a carriage return or a Unicode line separator inside keeps its severity. It was added to the
  entry before it, where the Health check did not see it.

**First steps**

- **Docker Compose from Open Exchange's page:** the command to fetch `docker-compose.yml` was broken there (404), because that
  site replaces the names of files the README links to. The README's links are whole addresses now.
- **From the sources:** `docker compose -f docker-compose.build.yml up --build` stopped with a type error since 1.7.0. It
  builds again, and CI builds that image from now on.
- **The first start of a container** no longer raises a serious alert, "System appears to have failed over from node ...", left by
  the machine that built the image. A container made anew on data kept from an older one still raises it: there, the machine did
  change.
- **Sign-in page:** the accounts listed under the form are called the demo's, and when a password is refused the page says
  that a new IRIS wants its default password changed first, and where. The escalation role is explained in words.
- **README:** what IPM needs and where to type the command, how to remove Aperture, and that the single container goes before
  Docker Compose is tried.
- **Similar entries** said "0 entries indexed" under the matches right after it had built the index.

**Demo**

- SQL runs in the namespace `%SYS`.

**Dependencies**

- nginx 1.31.6 to 1.31.11 in the portal's own image (`docker/Dockerfile`), with the security fixes since; its build stage uses Node 22.24.0.
- @tanstack/react-table 8.21.3 to 9.3.1, and jsdom 26.1.0 to 30.1.3 for the unit tests, which now need Node 22.22.2 or later.
- Bump the minor-and-patch group with 11 updates: @tabler/icons-react 3.53.0 to 3.62.0, @tanstack/react-query 5.108.4 to 5.108.9, zustand 5.1.0 to 5.1.1, @playwright/test 1.65.1 to 1.66.1, @testing-library/user-event 14.6.13 to 14.6.15, @types/react 19.3.3 to 19.3.4, eslint 10.16.0 to 10.17.0, globals 17.14.0 to 17.15.1, postcss 8.5.34 to 8.5.35, prettier 3.10.1 to 3.10.3, typescript-eslint 8.74.0 to 8.77.0.

## 1.7.5 - A sign-out ends everything, and safer exports (28 December 2026)

**A sign-out cuts off all that the session started**

- **What was still running went on after a sign-out.** When somebody then signed in in the same tab, a request of the
  old session could be sent again, to the old session's instance, with the new session's token or, where JWT is off, its
  password. A hostile instance could have collected credentials for another one that way. Now every request, retry, token
  refresh and poll belongs to the sign-in it was started under and ends with it.
- **A late answer changes nothing for the next account.** An SQL statement still running at the sign-out appeared in the
  next account's history, a change in its activity list, a job in its Job Center. A run of several changes now stops
  where it is. What was already sent to IRIS is left to finish: a sign-out takes nothing back.
- A sign-in starts without the history, activity and jobs of the account before it, also after a failed sign-in
  under the old name, and ends the session it replaces on the instance.
- The sign-in page says when the instance did not confirm a sign-out, or not within ten seconds (twenty when a token
  refresh was still under way): the session may go on there until its tokens expire, by default 15 minutes.
- When a session ends by itself while a change is under way, the sign-in page names that change. Its answer is lost with
  the session, so look whether it took effect before you send it again.

**Exports**

- **curl, `.http` and Postman:** what a REST application's description says about its paths can no longer turn the
  exported address into another host's, nor (with `..`, encoded or not) into that of another instance behind the same
  proxy, nor add lines to a `.http` file. A `{{password}}` in a description stays text, where VS Code and Postman filled
  in the password; so does a `{{$processEnv HOME}}`, where VS Code filled in a variable of your computer.
- **Your user name in these exports,** which the instance says, is taken as text in the same way. A hostile instance could
  have answered with a name that holds a line break or `{{...}}`: the `.http` file then sent the request, with the password
  you filled in, to a host of its choice, or a variable of your computer to the instance.
- **CSV:** a formula is neutralised also where a spreadsheet that separates by semicolon or tab starts a new cell, and
  behind leading spaces. The same goes for a negative number at the start of a row when the next cell would go on from
  it: with a decimal comma, Excel can read `-5,3+1` as a formula.
- **A production host's settings:** the value of a setting named after a secret (`Password`, `ApiKey`, `AuthToken`,
  `AccessKey`, `Pwd`) is hidden on the Settings tab and in its CSV export, where it was in clear.
- **API Explorer:** while the body typed is not valid JSON, no request is offered for curl, VS Code and Postman. A secret
  nested in such a body was copied in clear.

**Container**

- With `IRIS_PASSWORD` set, `CSPSystem` no longer keeps the published password `SYS`. The Web Gateway inside the
  container signs in with this account, which holds no role; it gets a random password when the container starts, also on
  a durable directory from an older version. For a few seconds of that one start the gateway can answer HTTP 500.
  **If a Web Gateway of your own signs in to this IRIS as `CSPSystem`,** give it an account of its own, with a password
  you set in IRIS.
- Afterwards, and at each later start, the container asks the gateway whether it still gets through to IRIS, and gives it
  another password when it does not. If that does not help, the log says so and the container is unhealthy. It counts as
  healthy only once all its passwords are in place. A password of your own that `CSPSystem` had before is left alone, and
  the gateway is not asked then.
- A start cannot change the password where IRIS's terminal asks for one, or where the gateway's `CSP.ini` is mounted
  read-only. If `SYS` still works for `CSPSystem` then, the log says so and the container is unhealthy.
- After a container was killed, by a power cut for example, its next start could leave the portal closed until another
  restart: IRIS ended the process that now had the number of the old web server, which could be the one that takes
  connections. The container removes that number before IRIS starts.

**Dependencies**

- Bump the minor-and-patch group with 14 updates: @tabler/icons-react 3.49.0 to 3.53.0, @tanstack/react-query 5.104.3 to 5.108.4, zustand 5.0.15 to 5.1.0, @axe-core/playwright 4.14.0 to 4.14.1, @playwright/test 1.64.1 to 1.65.1, @testing-library/user-event 14.6.8 to 14.6.13, @types/react 19.3.0 to 19.3.3, eslint 10.13.0 to 10.16.0, eslint-plugin-react-refresh 0.5.7 to 0.5.8, globals 17.13.0 to 17.14.0, postcss 8.5.30 to 8.5.34, prettier 3.9.10 to 3.10.1, typescript-eslint 8.71.2 to 8.74.0, vitest 5.0.5 to 5.1.2.

## 1.7.4 - Forms IRIS refused, and logs that rotate (27 December 2026)

**A refused `IRIS_PASSWORD` no longer leaves SYS in force**

- Up to 1.7.3, when IRIS refused the password given to the container (by default one of fewer than 3 or more than 255 characters), the published
  password `SYS` stayed in force on every account of the image, `_SYSTEM` included, and only a line in the log said so. Now
  those accounts get a random password, and the log says what to do. If SYS cannot be switched off, the container is unhealthy.
  **On 1.7.3 or older, check:** if `_SYSTEM` still signs in with `SYS`, change the password of `_SYSTEM`, `SuperUser`, `Admin`
  and the other enabled accounts in IRIS.
- Without `IRIS_PASSWORD`, the log warns that the accounts have the published password. The README and `.env.example` gave 32
  characters as the most IRIS takes; it is 255.

**Forms that IRIS 2026.2 refused**

- **Create user, New task, routine mapping, Truncate, Expand into new volume and Clear counters** were refused by
  IRIS 2026.2 (400 or 415), while the demo took them; 2026.3 refuses all but the last. They now send what IRIS takes. The task form asks for the days of a
  weekly or monthly task and for a first run in the future, as IRIS requires, and the routine mapping form no longer
  asks for a type, which the API does not take. Expand asks for the new volume's size.
- **The demo and the tests refuse what IRIS refuses.** Which fields the body of each write may and must hold is now a record
  of a real server, 154 operations (`src/mocks/write-contract.json`), checked against the image in CI. Every POST
  and PUT the screens send, the API Explorer's aside, is clicked once in a browser, in the same steps on the demo and on a
  real IRIS, except the activation of a licence key, which only the demo gets.
- **Clear counters asks first**: it cannot be undone.
- A service's description is shown and no longer offered for editing: IRIS answers 200 to a change and keeps the old one.
- **API Explorer:** the SMTP password, the OAuth client's server definition, a web application's `Type`, Clear counters and
  the superserver go out in the form IRIS takes where the specification says otherwise, each with its note.

**Create no longer overwrites**

- Creating a role, namespace, web application, resource, TLS configuration, wallet collection, secret, mapping or database under a
  name that is taken changed the existing one without a word. The form now looks the name up first, says that it
  exists and sends nothing. The API has no request that only creates, so one case remains: when two people create the
  same name in the same instant, IRIS either refuses the later one, which is then told that the name exists, or lets it
  change the other's, and the form says that this may have happened.

**Similar entries and rotating logs**

- **The rotation of a large `messages.log` broke Similar entries for good.** Deleting the old file's entries from the vector
  index took longer than the web server waits, wrote gigabytes of journal and rolled back, at every try. A rotation now
  deletes nothing: the entries follow the file to its new name. A server that is stuck recovers at the next use.
- **Entries of a log file that is gone** are no longer listed, nor do they crowd out the ones that are still there. Once they are a tenth of the index, it is emptied and built again
  from the files, in the usual short calls, which go on where they were after a restart.
- When the index cannot be brought up to date, Similar entries answers from what it holds and says so.

**Smaller**

- The page's title is no longer garbled for a moment while IRIS serves the page.
- `GET /api/aperture/logs/read` answers 400 to a `before` that is not a whole number, where `1e400` gave a server
  error. An empty `before=`, `bytes=` or `limit=` is refused too; leave the parameter out for its default.
- The README says that `IRIS_PASSWORD` leaves `CSPSystem`, the account of the container's Web Gateway, as it is. The demo's host
  and the nginx version are named as they are now.
- Aperture's new mark, and a notice in the online demo with the way back to mxsalata.com (both on `main` since
  November).

**Going back to 1.7.3**

- The wording index of 1.7.4 names its files in a way 1.7.3 does not know. Empty it first, in the namespace of the
  package: `Do ##class(Aperture.LogIndex).Drop()`. Then uninstall the package (IPM installs no older version over a newer
  one) and install 1.7.3, which builds the index again. In a container, run `zpm "repo -reset-defaults"` before the install:
  the image's package manager starts without a registry.

## 1.7.3 - Dependency updates (20 October 2026)

- Bump the minor-and-patch group across 1 directory with 10 updates: @tabler/icons-react 3.48.0 to 3.49.0, @tanstack/react-query 5.103.2 to 5.104.3, react 19.3.0 to 19.3.1, react-dom 19.3.0 to 19.3.1, @axe-core/playwright 4.13.0 to 4.14.0, @playwright/test 1.63.0 to 1.64.1, @testing-library/user-event 14.6.7 to 14.6.8, postcss 8.5.28 to 8.5.30, prettier 3.9.9 to 3.9.10, vitest 5.0.2 to 5.0.5.

## 1.7.2 - Dependency updates (20 October 2026)

- Bump the actions group across 1 directory with 3 updates: actions/setup-node 7.0.0 to 7.1.0, actions/upload-artifact 7.0.1 to 7.0.2, actions/download-artifact 7.0.0 to 8.0.2.
- Bump the eslint group across 1 directory with 3 updates: eslint 9.39.5 to 10.13.0, globals 17.12.0 to 17.13.0, typescript-eslint 8.70.1 to 8.71.2.

## 1.7.1 - Dependency updates (19 October 2026)

- Bump nginx from 1.30-alpine to 1.31-alpine in /docker.
- Bump vitest from 4.1.11 to 5.0.2.

## 1.7.0 - SQL statements in the audit log (19 October 2026)

- **SQL audit.** The SQL screen says when IRIS does not write the statements run there to its audit log: "IRIS SQL
  audit is disabled" (as IRIS ships, every `%System/%SQL` event is off), under any user. It reads system-wide
  auditing and the Dynamic SQL events: changes are audited with `DynamicStatementDML` and `DynamicStatementDDL` on,
  queries with `DynamicStatementQuery`, and the notice is calmer when only queries go unrecorded. An account with
  `%Admin_Secure:U` can switch change auditing on from there, query auditing as a separate step and system-wide
  auditing if it is off, each confirmed (it applies to every SQL client and grows the audit database), refused in a
  read-only tab, recorded in Activity and read back; any other account is told the state is unknown. The Health
  check's auditing check reports SQL statements not audited. The demo lists the `%SQL` events IRIS 2026.2 has, all
  off, counts the SQL screen's statements under them and writes them to the audit log once they are switched on,
  and audits a change to an event as IRIS does.

## 1.6.0 - FHIR servers of IRIS for Health (18 October 2026)

- **FHIR servers** (IRIS for Health and Health Connect), in a new Health group: every FHIR-enabled namespace and its
  servers with their FHIR version, storage, state and resources stored; a server's configuration, resources per
  type and re-index progress, the resource types and interactions its CapabilityStatement declares, and its jobs;
  the FHIR packages loaded. A server can be disabled and enabled (read back from IRIS), and reset, decommissioned or
  deleted after its URL is typed, each as a job followed to its end. A server that answers a search without
  credentials is called out, as is debug mode. Through InterSystems' FHIR Server Management API
  (`/csp/fhir-management/api`), with the session's own sign-in; on IRIS, the screen says the API is not there.
- **What the FHIR screens say.** A server is called open only when an anonymous search of its resources answers:
  IRIS serves every server's `/metadata` to anyone, so that alone no longer raises the alarm. An answer that is not
  a CapabilityStatement says the server is not reachable through this deployment. An unknown server, job or
  namespace says so instead of claiming the instance is not IRIS for Health, and on plain IRIS the missing-API
  explanation is shown whatever page the 404 carries. The dialog closes once IRIS accepts a reset, decommission or
  delete; the job is followed after it (a failed poll tried again, one still running after three minutes said to
  be running, and nothing followed once the page is left). Disabling a server on a LIVE instance asks for its URL;
  a decommissioned server's Serves tab says it serves nothing; the Packages tab picks the namespace. nginx and the
  Vite proxy forward only an endpoint's `/metadata` and that search from `/csp/healthshare`, GET only and without
  credentials.
- **One menu entry per screen.** The FHIR screens sit under `/health/fhir`, and the menu marked Health check as
  well as FHIR servers there; the longest matching entry is now the only one marked. nginx passes `X-Forwarded-For`
  and `X-Forwarded-Proto` on the interoperability, SQL and FHIR routes too, and the README and the multi-instance
  recipe list every route the screens read.

## 1.5.0 - SQL as yourself: queries, the catalogue, plans and the statements (18 October 2026)

- **SQL.** A new screen in Operations runs SQL in any namespace as the signed-in account, so IRIS applies that
  account's SQL privileges: parameters, a row limit, results with each column's SQL type (sortable, filterable,
  CSV), `EXPLAIN`'s plan, and recent statements in the tab. The catalogue lists schemas, tables and columns from
  `INFORMATION_SCHEMA`, with the first 100 rows of any table; two more tabs show the statements running now and the
  statement index with its statistics, the SQL diagnostics that stayed in the classic portal until now. A statement
  that changes data is named before it runs (what it does, in which namespace, with no undo), confirmed, refused in
  a read-only tab and recorded in Activity. Through the Atelier API (`/api/atelier`, the API VS Code uses), which
  takes a password only, so a JWT session gives it once, as for REST services. The demo runs the statements in a
  small SQL evaluator of its own over a few tables (an engine that compiles SQL to JavaScript would need
  `unsafe-eval`, which the Content-Security-Policy refuses).
- **A comment can no longer hide a change.** The statement is read left to right in one pass, so an apostrophe in a
  comment (`-- don't`) no longer opens a string that swallows the `DELETE` after it, and `--` inside a string or a
  delimited name starts no comment. Such a statement was taken for a read: no confirmation, sent from a read-only
  tab, not recorded in Activity. A text of comments only is not run.
- **No Atelier session outlives sign-out.** The browser kept the CSP session cookie `/api/atelier` sets, and that
  cookie alone ran SQL as the account after sign-out. Aperture now keeps no cookie from it (as for `/api/mgmnt`):
  every request carries its own credentials.
- **Opening SQL no longer signs the other screens out.** IRIS answers an account without `%Development:USE` with
  a 401, as for a wrong password, and the SQL screen then forgot the password the Messages log, REST services and
  the Health check share. Now only `/api/atelier` remembers the refusal, never sends those credentials there again,
  and says it was a wrong password or a missing `%Development:USE`. A password typed on the SQL screen's own gate
  that `/api/atelier` refuses is forgotten everywhere, so the other screens do not try it again.
- **First 100 rows works for any table name.** The catalogue's preview quotes the schema and the table as delimited
  names (`"Sample"."Order"`), so a reserved word or an unusual character no longer fails; the demo reads delimited
  names too, matching them whatever their case, as IRIS does.
- **Explain works with parameters filled in.** The values typed for a query were sent with its `EXPLAIN`, which
  IRIS refuses (SQLCODE -400); a plan is now asked for without them, and the demo refuses them as IRIS does.
- **A SELECT that calls a stored function is asked about.** IRIS runs SqlProc class methods as functions inside a
  SELECT, and some of them write (`%iKnow_Objects.DeleteDomain`), so a SELECT that calls a schema-qualified
  function is now named, confirmed, refused in a read-only tab and recorded in Activity, as a CALL is. The check
  reads the text only: an unqualified stored function still passes for a built-in one.
- **A procedure's result set is shown.** A CALL (or a SELECT that calls a stored function) that answers rows now
  shows them in the table, with their CSV export, where the screen used to say that IRIS reports nothing for a
  change.
- **Recent statements keep no passwords and end at sign-out.** A statement that may carry a password
  (`IDENTIFY BY`, `IDENTIFIED BY`, `PASSWORD`) is no longer kept in the tab's list of recent statements, and the
  list is forgotten at sign-out, so the next account on the tab does not see it.
- **Overlapping runs show the newest answer.** Ctrl+Enter, Explain and the catalogue's preview could start a run
  while another was out, and whichever answered last replaced the result, with the Run button idle while a run was
  still out; now only the newest run's answer is shown, and each run that succeeds is kept in Recent.
- **Changing the namespace starts afresh.** The last result, a run still out and the catalogue's chosen schema and
  table no longer carry over to another namespace, and a result's CSV export is named after the namespace it came
  from.
- **A namespace that is not there says so.** IRIS answers a query in a namespace that does not exist with a
  bodiless 404, which read as "the /api/atelier web application is not enabled"; the message now names the
  namespace, and a link whose `?ns=` the instance does not list (a stale bookmark, a typo) opens the default
  namespace with a note; `%SYS`, left out of the list, still opens from a link. The demo answers such a namespace
  as IRIS does.
- **SQL errors read as text.** IRIS escapes an SQL error's message for HTML, and only `&#39;` was decoded, so a
  name with `<`, `>` or `&` showed `&lt;`, `&gt;` and `&amp;`, in the error and in Activity; the whole message is
  decoded now, and the demo escapes its messages as IRIS does.
- **The demo's SQL behaves more like IRIS's.** Its conditions compare strings whatever their case, as IRIS's
  default collation does (`City = 'leeds'`, `%STARTSWITH 'ada'`), while a number and a value written through a
  parameter still compare as numbers; and it skips `--` and `/* */` comments, which it used to refuse.
- **Recent statements stay with their account after a reload.** A reload ends a Basic session (and a JWT session
  not kept) without signing out, and the next account to sign in on that tab and connection saw the previous
  account's recent statements, Activity and jobs; signing in as another account now starts afresh.

## 1.4.0 - Productions: every production, its hosts, their errors, start and stop (18 October 2026)

- **Productions.** A new Interoperability group: every production of every namespace the account may use for
  interoperability, its state and its hosts by status; a production's hosts with their errors of the last 24 hours
  and the newest one, read from each host's event log (a host's status only tells how its last message went); and a
  host's event log, messages, queue, connections and settings in a drawer. Read through `/api/interop-editors`,
  the API of IRIS's own Interoperability UI, with the session's own sign-in. Message dates, which IRIS sends in UTC,
  are shown on the instance's clock like everything else. Checked in a browser against IRIS for Health 2026.2
  (`e2e/live/productions.spec.ts`, with the test production of `scripts/live/lab.mjs`); the demo has the two
  productions its dashboard already charts.
- **Start and stop a production or one of its hosts.** From the production's header and a host's drawer, each
  confirmed (stopping a production on a LIVE instance asks for its name), refused in a read-only tab and recorded in
  Activity. IRIS answers success to any request on that route, so Aperture reads the state back and says what IRIS
  reports now, or that the change did not happen. The buttons follow the privileges IRIS reports for the account.
- **The other applications' sign-in follows the SysAdmin client.** A refused refresh ends the session there too,
  answers count for the reachability pill (a 502 from the proxy turns it red), and a 401 the client has already
  answered with a fresh token is final: nothing retries it, so it no longer rotates the session's tokens again, and
  it says which web application refused the token and why it may, not that the credentials are wrong. A page
  where JSON was expected (a path no proxy passes on to IRIS) is an error, not an empty list.
- **A production's errors say what IRIS can tell.** IRIS returns a host's newest 50 event log entries and nothing
  older, so a busy host's count of the last 24 hours reads `n+`, the screen says so, and the marker IRIS ends such a
  log with no longer shows as a row of `undefined`. A busy host whose newest entries hold no error reads a plain
  `0+`, not a red badge. A refresh (or auto-refresh) reads the event logs again once they are 30 seconds old. The Messages tab's id column is the body id, which is what IRIS sends under `Header`.
  An account IRIS does not let read event logs, messages or queues is not sent those reads, and the screen and
  drawer say why. Where the namespace has another production, the screen says that IRIS finds a host's log by its
  name across the namespace.
- **A troubled production can be recovered.** Ens.Director refuses to start a production that did not shut down
  cleanly and stopping one does nothing, so it is offered Recover, which leaves it suspended and ready to start; the
  page no longer calls it stopped beside itself, and counts its hosts' errors. The start, stop and recover buttons
  need both run privileges, as IRIS does, and say when IRIS would refuse a read-only production; the Read-only row
  gives its real causes. While another production of the namespace runs, is troubled or is suspended, the page
  says so and why, and disables Start, which Ens.Director would refuse. The demo follows Ens.Director: a production
  does not start while another runs, and a stopped or recovered production keeps its event logs, messages and
  queues, so a suspended production's errors still count.
- **The demo's interoperability API is held to IRIS's answers.** The mock-versus-IRIS test now checks the reads of
  the production screens against the shapes IRIS for Health 2026.2 sent (`p-interop.json`), and found a host's pool
  size given a default IRIS does not have.
- **The readiness report checks `/api/interop-editors`**: enabled, and with JWT, that it takes JWT and shares
  `/api/admin`'s by-ID group, which is what lets the Productions screens use the session's token.
- **`scripts/live/lab.mjs` fails when the test production does not start**, and `--stop` leaves alone a production
  of the namespace other than the test one.
- **nginx passes the client's address to every IRIS route.** `/api/monitor/`, `/api/aperture/` and `/api/mgmnt/`
  now set `X-Forwarded-For` and `X-Forwarded-Proto` as `/api/admin/` already did.
- **source-map-js 1.2.2** (a build-time dependency) closes GHSA-68fv-2mgg-jv7q; `npm audit` reports nothing.
- **A dependency release no longer runs package code next to a write token, or publishes a newer commit.** The
  updated packages are installed and built in a job with a read-only token it does not keep; a second job, which
  holds the write token and runs no package code, checks that the commit touches only the release's files, and
  `package.json`, `package-lock.json` and `module.xml` only in their version, then pushes, tags and releases it. Both work on the push's own commit, not main's tip: when main has moved on, the
  release is left to the newer push's run, and the image job builds the push's commit. Before, a run could check
  out a commit pushed while it was running and publish it as `latest`, and as the version, before that commit's
  own checks had run.
- **The log reader is not asked for by an account without %Admin_Operate.** `/api/aperture`'s web application
  requires that resource, and IRIS refuses an account without it with a 401, as if the password were wrong, and
  audits a LoginFailure. Such an account no longer sends that request from the Logs page, the Messages log, the
  About page or the health check: the Messages log says which resource it needs instead of asking for a password
  (a JWT session's stored password is no longer forgotten), and the health check lists the log check as needing
  %Admin_Operate. The demo answers such an account with IRIS's 401.
- **The Messages log pages past a line longer than its window.** The log reader skipped a window that held no
  line start and answered the same empty window again, so "Older lines" stayed enabled, read nothing, and nothing
  older than a line over 64 KiB could be reached. It now answers that line in pieces, one per window, and the page
  stops and says so when an older reader answers the same window twice.
- **The Explorer's request export redacts secrets in a body that does not parse.** A body with a typo (a trailing
  comma, a missing quote, a value without quotes) went into the curl command, the `.http` block and the Postman
  collection as typed, password included, although the panel says secret values are redacted. Such a body is still
  exported as typed, with every secret value masked: each secret key is found on its own, so a quote missing
  earlier in the body does not hide a later password.
- **Similar entries work for an operator account.** The wording index ran its SQL as Dynamic SQL, which checks
  table privileges the package never grants, so an account with %Admin_Operate but not %All (the %Operator role)
  would get a 500 from the index and from Similar entries. Its statements are now prepared without that check
  (`aperture_sql.py`, beside the vectoriser), as the routes already check %Admin_Operate. A refresh no longer
  passes over an entry it failed to insert for any reason other than already holding it.
- **The log reader keeps the shared password under an escalation role.** A session signed in with an escalation
  role is granted that role's resources, but the log reader's password signs in as the account alone, so IRIS could
  refuse it with a 401; that cleared the password REST services were using, and the health check sent it again
  every five minutes. Now the password is kept, not sent to the log reader again, and the message says why.

## 1.3.0 - Every screen fits a phone and a laptop (2 October 2026)

- **Nothing spills out of its card on a narrow screen.** The dashboard's upcoming tasks put the time under the
  name and keep the status inside the card (on a 1280-pixel laptop the badges sat 92 pixels outside it, on a
  phone the page scrolled sideways); a database's volumes, the license servers and the connections scroll
  sideways inside their card on a phone (`CardTable`). A browser test opens every screen at 360 and 1024 pixels
  and fails when anything scrolls the page sideways or leaves its card.

## 1.2.0 - Similar entries in plain sight, dependency updates that release themselves (29 September 2026)

- **An opened log entry says how often its message was logged.** The Messages log's entry panel now shows the
  count of entries worded like it ("Seen at least 250 times since ...") as it opens, read from the wording index
  as it stands, without indexing anything; **Show similar entries** lists them as before. The page says so under
  its title, and the demo's index is ready from the start, as on an instance that has used it, so Similar entries
  (IRIS Vector Search) no longer hides behind a button nobody knew to press.
- **The README links the video** and lists two more bonuses in its table: the YouTube video and the first-time
  contribution.
- **Dependency updates arrive monthly and release themselves.** Dependabot runs monthly, with the
  Mantine packages as one group at every update type (they share a version, so a major arrives for all
  of them at once) and the ESLint packages as another; the build stage's Node major is ignored (an LTS
  line, moved by hand). A pull request from Dependabot no longer fails the "www/ is current" check (the
  build is still checked). Once merged into `main`, the updates make a patch release: a job reads the
  Dependabot commits since the last version tag, so pull requests merged together make one release that
  names them all. When one of them changed `package.json` or its lockfile, the last figure of the version
  moves (`package.json`, `module.xml`), the changelog gets a section naming every update, `www/` is
  rebuilt, and the commit (by github-actions[bot]) is tagged and released on GitHub; the image is built
  from it and published as that version, so `main` always carries the build the IPM package ships. No
  run that Dependabot starts holds a write token, and runs on `main` no longer cancel each other, so a
  release is never cut off halfway. On `main`, CI publishes the image as `latest` and an immutable
  `main-<sha>` tag, and sets the version's tag once, when the registry has none: a release keeps its
  image.

## 1.1.1 - Dependency updates (28 September 2026)

- Bump globals from 16.5.0 to 17.12.0.
- Bump node from `b6f26b3` to `0a7108b` in /docker.
- Bump the minor-and-patch group across 1 directory with 4 updates: @tabler/icons-react 3.46.0 to 3.48.0, @tanstack/react-query 5.103.1 to 5.103.2, prettier 3.9.7 to 3.9.9, typescript-eslint 8.70.0 to 8.70.1.

## 1.1.0 - Suspended tasks as IRIS holds them, resource writes read back, the keyboard everywhere (28 September 2026)

From the comments on the article about the specification (Joshua Brandt, building OcuPilot on the same
API, found what Aperture had misread and one write it would have missed), and a second review of 1.0.5.

- **Suspended tasks show as suspended.** `GET /v2/tasks` answers `Suspended` false for every task,
  suspended ones included (sysadmin-api-specification issue #1; on IRIS for Health 2026.2, 2 of 19
  tasks suspended by `/v2/task/info`, none by the list). Aperture had read it as a lag after a suspend.
  The Tasks screen now reads each task's state from `/v2/task/info` (four at a time; "Unknown" for an
  account without `%Admin_Operate:U`), the Health check finds suspended tasks the same way, the task
  page no longer compares with the list, and the demo's task list answers as IRIS does. The quirk is
  now `task-list-suspended-false`.
- **A resource save is read back.** IRIS can answer 200 and keep nothing: a description longer than
  the 256 characters `Security.Resources` holds leaves the resource as it was. Every resource write is
  now read back, and when IRIS did not keep a field the portal names it and keeps the dialog open; the
  description field stops at 256 characters. Quirk `resource-put-not-kept`; the demo drops a long
  description the way IRIS does.
- **The Job Center's progress bar follows every poll.** A poll that moved only the progress figures
  in a task's `Result`, without a new console line, was dropped, so on a real instance the bar stalled
  between lines; progress now counts as a change on its own.
- **Similar entries don't wait out a busy index.** When another refresh holds the wording index, the
  search stops refreshing and answers with what is indexed, rather than asking up to 12 times.
- **The keyboard reaches everything.** Sortable table headers are buttons, so every list sorts with
  Enter or Space; "Skip to content" is the first Tab stop on every page and takes the focus past the
  navigation (without changing the route); the Refresh menu names its current interval "(current)"
  rather than marking it with a bullet only; timestamps carry their second reading as hidden text for
  screen readers, with no tab stop added.
- **Three more actions ask first.** Suspending or resuming the task manager, running a task now, and
  switching auditing off (in red) each open a confirmation, like every delete and purge.
- **The Health check says what it could not read.** An account that may list tasks but not read
  their state gets "The state of N of M tasks could not be read" rather than tasks taken for active.
- **Smaller fixes.** "Enable account" sends only the change, like "Disable account". A process page
  stops asking once the process has ended, and says so. A full disk's card says "The disk is full"
  instead of an empty size. Connections and the sign-in form warn that another origin fails in the
  browser (no CORS headers, and on the builds with their own policy, the Content-Security-Policy).
  The curl exports say they are quoted for bash and zsh. A test ties the About page's "New in" to the
  package version. The Tasks screen keeps each task's state for a minute.
- **The README reads the same on Open Exchange.** Open Exchange renders every line break inside a
  paragraph as a break, so the README's hard-wrapped paragraphs came out broken mid-sentence on the
  listing. Each paragraph and list item of README.md is now one line (Prettier `proseWrap: never` for
  that file only).
- **The spec findings credit OcuPilot.** `docs/SPEC_FINDINGS.md` has a "Found with OcuPilot" section
  (the task list, `GET /v2/web-app` without `Type`, `WSGIType` as a string, the resource write), and
  notes that the OAuth field of finding 6 and the halved journal records reproduce on IRIS for Health
  2026.2.
- **Links that work on Open Exchange, and the second article.** Open Exchange rewrote the README's
  in-page links (the Docker and IPM badges, the jump links, the "more" links) to GitHub's file tree,
  where they lost their place; they now point at the section of the README on GitHub. The second
  article, "20 places where the SysAdmin API specification and IRIS disagree", is linked from the
  header, the bonuses table, the spec findings section and `docs/SPEC_FINDINGS.md`. "For judges" starts
  with the Health check and Similar entries, and "Tested on real IRIS" no longer repeats the
  verification section.
- **The README says why one image.** A "Why one image" section: the image is the official IRIS
  Community 2026.2 with the package installed, Aperture has no server of its own to put in a second
  container, part of it lives inside IRIS, the browser needs one origin, and what CI checked is what
  runs. The image and Compose sections point to it, and the compose file's header says the same.

## 1.0.5 - A review applied, and Docker Compose step by step (28 September 2026)

A review of 1.0.4, applied, a new About page, and the README's instructions for Docker Compose.

- **The About page says what this installation is.** Aperture's version, the instance and how you are
  signed in, the SysAdmin API's specification, the log reader's version when the session may ask it
  (or where to connect it), and where the portal is served from; then what is new in this release, the
  keyboard shortcuts, a privacy note (Aperture talks to your IRIS and nothing else), and links to the
  source, the changelog, the docs, the listing and the article.
- **Docker Compose, step by step.** The README sets Aperture up from two files in a folder, with no
  clone and no build: the compose file, a `.env` with the password, `docker compose up -d`, and the
  commands for the log, restarts, updates and removal, with what each keeps. The compose file brings
  the container back after a reboot (`restart: unless-stopped`) and gives IRIS 60 seconds to shut
  down cleanly; a test keeps the README's copy of it identical to the file.
- **A restart keeps the passwords changed in IRIS.** With `IRIS_PASSWORD` set, the image made it the
  password of every enabled account at every start, including accounts an administrator created later
  and passwords changed since. It now applies it once, at the container's first start (a marker beside
  IRIS's data: the durable directory when `ISC_DATA_DIRECTORY` is set), and only to the accounts the
  build gave `SYS`, which `init.script` records in `image-accounts`. CI changes `_SYSTEM`'s password in
  IRIS, restarts the container and signs in with the new one.
- **Similar entries: a GET only reads, and refreshes take turns.** `GET /api/aperture/logs/similar`
  refreshed a stale index before answering, a write on a GET that two callers could run at once. It now
  answers from what is indexed; the portal and `live-check.mjs` bring the index up to date with
  `POST /logs/index` first, as the portal already did, and a refresh holds a lock on
  `^Aperture.LogIndex` (a second one waits up to 20 seconds, then answers `busy` and adds nothing).
- **The log reader reports the package's version.** `GET /api/aperture/` said `version: 1.1.0`, the
  reader's own numbering. `version` is now the installed package's (from IPM's record of the module),
  and the reader's routes have `readerApiVersion` (1.2.0: the GET above no longer writes).
- **A Content-Security-Policy where IRIS or GitHub Pages serves the portal.** nginx sent one; the
  `/aperture` web application and the demo did not, and the tokens live in sessionStorage. The builds
  for them (`build:www`, `build:demo`) now carry nginx's policy as a meta element: scripts from the
  portal's own files only, calls to its own origin only (`VITE_CONNECT_SRC` adds origins, for a proxy of
  your own that sends CORS headers). The nginx build keeps relying on the header, which can allow more
  origins at run time.
- **React DOM leaves the entry chunk.** `react-dom/client` is an entry point of its own, which the
  vendor chunk did not list, so React DOM (200 KB) was part of the app's entry chunk and was downloaded
  again with every release. It is in the `react` chunk now, cached across releases; the entry is the
  app shell alone (121 KB), and its budget goes from 334 KB to 135 KB.
- **A revoked session signs out at once.** When the retry after a token refresh was refused too, the
  portal stayed signed in until the next request failed; it now signs out then and there.
- **Effects say what they react to.** The thirteen `react-hooks/exhaustive-deps` suppressions are gone:
  the effects read the newest values through `useEffectEvent` (React 19.2), and the Activity page's
  audit lookup is a stable callback.
- **Smaller components.** The dashboard (878 lines) is the page, its chart cards, its host gauges and
  the cards under the charts; the OAuth 2.0 tab (771) is its three roles in `security/oauth/`; the
  Wallet tab (675) is the list and its two dialogs, each mounted afresh for every opening.
- **CI.** The ObjectScript Quality hook is checked against its SHA-256 before it runs, and Dependabot
  proposes updates for the actions, the npm packages and the portal image's base images, weekly and
  grouped.
- **The README, shorter.** The six contest areas and the Ideas Portal ideas are lists rather than
  tables that scroll sideways; every screen is in `docs/FEATURES.md` and the 20 spec findings in
  `docs/SPEC_FINDINGS.md`; the Docker section is the image, the sources and notes (the one-liner on a
  host with more than 20 cores included); a security section; links to the listing, the article and the
  contest; no test counts typed by hand. Spec finding 7 is corrected: the Arabic comes with
  `Accept-Language: *`, which Node's `fetch` sends by default.
- **Small fixes.** `live-check.mjs` no longer points at a `.secrets/iris-password` file and a script
  that no longer exist; `.env.example` names the version tags without a number that goes stale;
  `docs/verification/latest.json`, a copy of the 23 September evidence that every local
  `verify:live` overwrote, is no longer tracked; the README's gallery shows the five screenshots the
  smoke run made but nothing showed; the clipboard test no longer depends on the two seconds the
  button says "Copied to clipboard".

## 1.0.4 - Vector Search, a Health check, Pastel and the one-command Docker image (28 September 2026)

- **Open Exchange's code quality check.** A workflow asks ObjectScript Quality to analyse the
  package's ObjectScript classes on every push to `main` (its community hook, pinned to a commit;
  it sends the repository's URL and the branch). The entry chunk's budget goes from 330 to 334 KB:
  1.0.4 is at 331.3 KB with the Health check's navigation entry, the coloured icons and the copy
  that works over plain HTTP.
- **Copy works on the portal IRIS serves over plain HTTP, and says so.** Browsers offer the
  clipboard API only on HTTPS and on localhost, so on `http://<server>:52773/aperture/` the copy
  buttons (the Explorer's requests, the raw JSON of a response, a REST route as curl) did nothing,
  silently. They now copy through the browser's copy command where the API is missing or refuses,
  keeping the focus where it was, and every copy shows "Copied to clipboard" (or how to copy by hand
  if the browser refuses both). An end-to-end test copies a request on a page without the API.
- **The package installs its Python vectoriser.** The first CI build with Vector Search stopped at
  IPM's Activate phase: a `FileCopy` of the single file `aperture_vectors.py` went to an empty
  target (`File not copied: -2`), although the six classes, the vector property and its HNSW index
  compiled on IRIS Community 2026.2. The vectoriser now lives in `ipm/python/lib/`, copied as a
  directory to `{$mgrdir}aperture-python/`, beside the portal rather than inside it, so a reinstall
  of the portal cannot take it away; the tests read it from there. Verified on IRIS for Health 2026.2
  on 28 September: the reload copied it, one call indexed the whole `messages.log` (2,688 entries) in
  5.2 s, a similar query took 0.3 to 0.6 s, `npm run verify:live` passed 26/26 with the wording index,
  and the drawer showed the same alert with other figures at 100 %
  (`docs/verification/2026-09-28-irishealth-2026.2/`, `e2e/live/similar.spec.ts`).
- **Aperture in one command, from the GitHub Container Registry.**
  `docker run -d --name aperture -p 127.0.0.1:52773:52773 ghcr.io/mxsalata/aperture`, then
  `/aperture/index.html` as `_SYSTEM` / `SYS`: IRIS Community 2026.2 with the package installed,
  nothing to clone, build or install first. The image signs in with that documented demonstration
  password until a container sets `IRIS_PASSWORD`, which becomes the password of every enabled
  account but the Web Gateway's at every start (`docker/iris/start.sh`, `apply-password.sh`).
  `docker-compose.yml` now runs the published image with the password from `.env`
  (`.env.example` has the settings); `docker-compose.build.yml` builds it from the sources with
  nginx in front, as the compose file did before, and the build no longer needs
  `npm run iris:password` or a BuildKit secret (both removed). CI builds the image, checks it
  against the SysAdmin API with a password set at start and with the demonstration one, and only
  then publishes it: `latest` and the version from `main`, the version from a tag, `edge` from a
  feature branch, which CI now also runs on. The Pages deployment stays with `main`.
- **Disk free as a share of the disk.** A free size says little without the size of the disk behind
  it. The Databases screen's "Disk free" column now shows the share of each database's disk that is
  free; a click on a value, or the toolbar's "% of disk / Size" switch, shows sizes instead, and the
  choice is kept on this device. The Disk space card shows both, with a bar of the disk in use and
  its size ("9.2 GiB free of 78.1 GiB"). The share is `iris_disk_percent_full` of `/api/monitor`,
  read per database directory, because the SysAdmin API reports free space only (the volumes'
  `VolumeDirectoryTotalSize` is the database's own size; on IRIS for Health 2026.2 the durable disk
  is 72.3 % free, the image's file system 77.3 %); a database the monitor leaves out (IRIS does not report every one: IRISLIB never, on IRIS for
  Health 2026.2, IRISLOCALDATA at times) shows its disk's share, taken from the other databases on
  that disk; where a disk has no figure at all, the size is shown as before. The demo's monitor now labels its disk metrics as IRIS does (`id` the database,
  `dir` its directory) and reports whole disks rather than databases. Sizes no longer wrap in the
  table.
- **Similar entries in the Messages log, with IRIS Vector Search.** Open an entry and choose
  "Similar entries": the drawer lists the entries worded like it across `messages.log` and its
  rotations, each with a similarity percentage, and says how often the same message was seen and
  when it was first and last seen. The matching is by wording, not by meaning: the package keeps a
  wording index of the log on the instance, one row per entry with a 256-dimensional vector of its
  hashed words (`Aperture.LogLine`, a `%Library.Vector` property under an `%SQL.Index.HNSW` index),
  and answers `GET /api/aperture/logs/similar` with the nearest entries by `VECTOR_COSINE`. The
  index is incremental and bounded (a file's newest 8 MB first, then what was appended, at most 2 MB
  and 4,000 entries per call), refreshed before a search when it is behind, and the drawer says
  "indexing" while that happens; `GET` and `POST /logs/index` show and refresh it, and every window
  of `/logs/read` now carries the byte offset of each line, which names an entry. The vectoriser is
  written twice with identical output, Python for the package and TypeScript for the demo, checked
  by one fixture on both sides (`ipm/python/tests`, `src/lib/__tests__/logVectors.test.ts`); the
  demo's log repeats its messages with other numbers, so the online demo shows the feature. The
  drawer's close button now has a name for screen readers. `npm run verify:live` (CI's
  `verify-iris` job) reads the index and runs one similar query for the newest entry.
- **A Health check.** Under Overview, a screen that runs sixteen deterministic, read-only checks
  with the signed-in account's own access and lists the findings, highest severity first: disk
  space per disk; databases not mounted, read-only, not mounted at startup or near their maximum
  size; journal freeze-on-error and journal space; the last backup; UnknownUser; auditing and the
  login events; services and web applications open to unauthenticated access, and applications
  whose namespace is gone; accounts holding %All; X.509 certificates expired or expiring; tasks
  that failed or are suspended; the system monitor; serious alerts; licence use (over the limit
  is critical, 85 % a warning); and, with the log reader, severe entries of messages.log in the
  last 24 hours, each linked to its similar entries. Every finding says what it means, what to do,
  the evidence (the fields read, from which API, when) and opens the Aperture screen where the fix
  is made with its review and confirmation. A check the account may not read is listed as "not
  checked: needs %Admin_Secure", never silently skipped; there is no score, only the counts and
  the list of checks. Filters by severity and area, a search, "Run again", and an export as
  Markdown or JSON. The dashboard gets a card with the counts and the top three findings. The
  demo seeds a few things to find (UnknownUser enabled, the Login audit event off, an open
  terminal service, an application without its namespace); the databases are as they were.
- **Coloured icons in the navigation.** Every entry's icon has a colour of its own (Dashboard teal,
  Databases green, Locks red, Journals orange, Users indigo, Roles violet ...), labels in the normal
  text colour, so the list is easy to scan; neighbours always differ. The colour is that colour's
  text token, which every scheme already tunes to 4.5:1 on its surfaces, so the icons hold 3:1 on
  the navbar in Light, Dark and Pastel, on a hovered entry and on the active one; high contrast
  keeps them in the text colour. The command palette shows the same icons in the same colours.
- **Pastel is a theme of its own.** It was a tinted Light. It now has several soft hues working
  together: a lavender page, a sky navbar and a peach header, and the cards ("boxes") each in a
  gentle pastel (lavender, mint, peach, butter, sky, rose, in turn, with a border a step deeper than
  the fill), the dashboard's stat and gauge tiles among them; tables keep stripes and hovered rows in
  their card's own hue. The accent is a friendly periwinkle (buttons, links, the active navigation
  entry, focus rings). Meaning survives: green still means healthy, amber warning, red critical, in
  every badge, gauge and notification; the chart series take a step deeper so each keeps 3:1 on
  its card. Every text keeps 4.5:1 on every tinted surface (dimmed text 5.2:1 at worst, body text
  10:1), control borders and icons 3:1; the accessibility suite passes in all five modes. Light
  and Dark are untouched; System still follows the OS between them; high contrast still overrides
  Pastel; the splash follows Pastel, so nothing flashes on load.
- **Every drawer's and modal's close button has a name.** Mantine's close button has no
  accessible name of its own (axe-core rates the gap critical), and no drawer had been audited
  open before. The theme now gives it "Close" everywhere (Job Center, Devices, Database detail,
  Explorer, Activity, the log drawers), and the accessibility suite audits the Job Center drawer
  open in every mode.

## 1.0.3 - a mark of its own, a Charts picker, and plain text for Open Exchange (28 September 2026)

- **The package publishes from Open Exchange.** Submitting the application with "Publish in
  Package Manager" failed with "invalid character 0x13 at line 7 offset 30" (error #6901, from its
  XSLT XML transformer): Open Exchange's reader keeps the low byte of a character only, and the en
  dash (U+2013) in `module.xml`'s description became 0x13, which XML does not allow. The
  description is plain ASCII now, and a unit test keeps the whole file so.
- **No en or em dashes in the repository's own text.** After Open Exchange refused `module.xml`
  over an en dash, every en and em dash in the sources, tests, scripts and documents became a
  hyphen (the package descriptions read "Aperture: a modern management portal ..."), 118 in 47
  files, including the dash the screens show for a missing value. A unit test keeps it so. The
  recorded output of past runs (`docs/verification/`) stays as it was recorded, and the built
  portal keeps the few that come from third-party libraries.
- **The dashboard's Charts menu sits beside the charts, lists them A to Z, and can be rearranged.**
  It was a small grey button among the page's actions, easy to miss; it is now "Choose charts", a
  tinted button on a Charts heading directly above them. The charts are listed, and shown, A to Z by
  title on a fresh device, and they can be rearranged as the navigation menu can: hold one and drag
  it, or move the focused one with Alt+Up and Alt+Down, announced to screen readers. The dashboard
  follows, the order is kept on this device like the choice of charts, and "Reset to A-Z" puts it
  back. Both lists now share one hold-and-drag implementation (`src/components/useHoldToReorder.ts`),
  and the order helpers moved to `src/lib/order.ts`.
- **Touch scrolling after rearranging the menu.** Dragging a navigation entry on a touch screen left
  the page unable to scroll by touch until it was reloaded: the listener that holds the page still
  during a drag was a new function on every render, so the one removed at the drop was never the
  one added at the lift. It is one function now, and a unit test checks that the listener removed
  is the listener added.
- **Open menus pass the accessibility audit.** Mantine puts a focusable placeholder first in every
  menu, which an element with `role="menu"` may not contain (axe `aria-required-children`, serious);
  the audits had only seen menus closed. The theme leaves it out, so an opened menu focuses its
  first item, and the Charts test audits its menu open.
- **A mark of its own: an iris diaphragm.** Six blades round a hexagonal opening, one tint lighter
  each, on the rounded square in the portal's blues: the aperture of a lens, and IRIS. The header,
  the sign-in page, the browser tab and the README show the same mark; the tab and the README still
  drew the target of the first versions.
- **The About page is exact about server-side code.** It said there was none. The portal itself is
  static files calling the SysAdmin API, but the log files come through the package's read-only
  Embedded Python reader, and the page now says so.

## 1.0.2 - tested on a real IRIS for Health, with disk space, new themes and a choice of charts (28 September 2026)

- **A reload just after signing in no longer signs you out.** Sign-in stores the session for the
  tab, then reads `/info`. A reload or a typed address in that moment aborted the read; sign-in took
  the failure for a refused account and revoked the new tokens, and the page that loaded next
  restored them revoked: "Your session expired". A new session now ends only when the server refuses
  the account (401 or 403), as a restored one already did; a read that got no answer is left to the
  next page's own check. Found by the first live run of the security write probe on IRIS for
  Health 2026.2, where the `%Operator` account hit it on every immediate navigation.
- **The IPM package installs into a running container.** It copied the portal to
  `{$cspdir}aperture/`, the csp directory of the IRIS installation, which belongs to the image: on
  IRIS for Health 2026.2 with durable %SYS, `zpm "load"` into the running container stopped at
  Activate with `<13> Permission denied` and rolled back, and where such a copy succeeds it is lost
  whenever the container is recreated while the `/aperture` web application points at it. The
  portal now goes to `{$mgrdir}aperture/`, the instance's own manager directory, which durable %SYS
  keeps. Verified on that instance: the load completed, the readiness report passed all nine checks,
  and `npm run verify:live` with the portal URL passed 25/25, reading the log catalogue and a window
  of `messages.log` over HTTP. The CI image, which installs at build time, was not affected.
- **A click beside the command palette closes it.** The theme keeps every modal open on a click
  outside, so a half-filled form survives a stray click; the palette is a Mantine modal too and
  inherited the rule, so only Escape or a pick closed it. It now closes on its backdrop, while edit
  dialogs keep the rule (an end-to-end test checks both).
- **Disk space on the Databases screen.** A card above the table shows each disk that holds
  database files: its path, the free space IRIS reports, and the databases on it with their size;
  the table has a "Disk free" column. A disk is marked low under 10 GiB or under a tenth of the data
  on it, and critical under 2 GiB, in words as well as colour. The figures are the `DiskFree` of GET
  `/v2/database-dir/volumes`, read for every database four at a time; directories reporting the
  same free space are one disk. It works in a container too: on IRIS for Health 2026.2 with durable
  %SYS the screen shows the host disk behind `/durable/iris/mgr/` (2.6 TiB free, 12 databases) apart
  from the image's own file system under `/usr/irissys/mgr/` (77 GiB free, the three read-only
  libraries). The demo puts its application databases on a second disk that is running low.
- **The security write probe, complete on IRIS for Health 2026.2 (7/7).** `e2e/live/writes.spec.ts`
  now writes its results as it goes (one `writes.json` per run, kept when a test times out),
  registers the undo of every change to an existing object before making it and runs whatever a
  timed-out test left in `afterAll` (a timed-out run had left `%Service_Weblink` with a client
  address, put back by hand), records what the server stored next to what was sent, waits for the
  navigation before judging an escalated sign-in, creates its TLS configuration with the fields the
  spec requires, and confirms in the Explorer only when it asks. Its results, the live checks before
  and after the IPM install and the install transcript are in
  `docs/verification/2026-09-27-irishealth-2026.2/`.
- **Security edits send only what changed.** The edit dialogs of roles, resources, users, web
  applications, services and TLS configurations send the fields the review lists, as those of
  databases, journal settings and namespaces already did: IRIS merged a body naming one field for
  each of the six types. A field changed on the server since the dialog opened is kept unless it
  was changed here too, and disabling a user sends `Enabled` alone.
- **A resource without a public permission is not sent.** IRIS 2026.2 refuses one, on creation and
  on edit, with a 400 that carries no message (spec finding 8, now confirmed for both). The
  Resources form shows "none" without offering it, and a creation without a permission says why
  before sending anything; editing a resource whose public access was taken away in the Management
  Portal now sends only what changed, which IRIS accepts. The mock refuses it the same way, and
  keeps a TLS server's type when a PUT leaves it out.
- **The shape oracle, recorded again.** `scripts/live/shapes.mjs` against IRIS for Health 2026.2 on
  27 September found the same 74 operations in the same shapes, except that a busy process's
  `Process` in the dashboard is an integer as well as the padding rows' empty string; the mock's
  answers already fit, and the contract test passes unchanged.
- **Every screen walked again on IRIS for Health 2026.2.** The visual refresh of 1.0.1 and the fixes
  after it change no behaviour against the real instance: as the administrator all 32 screens open
  without a console error or a failed request, as the `%Operator` account only the screens that need
  another privilege answer 403, times read from New York are exact with and without a named zone,
  and the limit badges show (`docs/verification/2026-09-27-irishealth-2026.2/ui/`).
- **JWT switched off on a real `/api/admin`.** On IRIS for Health 2026.2, with `JWTAuthEnabled` off,
  `POST /login` is the bodiless 401 with `WWW-Authenticate: Basic` of spec finding 20, which had only
  been seen on IRIS Community and on `/api/mgmnt`; the portal signed in with Basic through the dev
  server and served by IRIS itself, with no browser login dialog. `npm run verify:live` took that
  401 for a failure: it now records it as JWT switched off, with the Basic fallback in use (22/22).
  Switched back on, the web application matched its earlier state field for field.
- **A softer Light theme.** White cards on a near-white page were too bright. The page behind the
  cards is now a cool grey, and the cards, navbar, header, menus, modals and the sign-in page sit
  just off white with a firmer edge; striped and hovered table rows move a step darker so they
  still show, and the loading splash follows. The text is not greyed: body text stays black, dimmed
  text reads at 7.0:1 on a card and 6.2:1 on the page, links at 6.4:1, and the status colours were
  darkened by up to five percent so every badge keeps 4.5:1 on the new page tone and on a hovered
  row. Dark and both high-contrast modes are unchanged.
- **A Pastel theme.** The appearance menu offers Light, Pastel, Dark and System. Pastel is a light
  theme on pale blue: a blue page, off-white cards, a navbar a shade deeper than the page, blue-grey
  borders, stripes and secondary text, and a deep slate for body text. Blue rather than green,
  because green already means healthy in this portal (`Mounted/RW`, `YES`, the `LIVE` pill, success
  notifications). The choice is a device setting next to contrast, applied before the first paint
  like the others, so nothing flashes on load; it is a light theme only: System still follows the
  OS between Light and Dark, and high contrast overrides it. The accessibility suite now audits
  every screen in five modes.
- **The navigation menu can be rearranged.** Hold an entry and it lifts; drag it and the others
  slide out of its way; let go and it stays there, on this device. A group moves by its heading, a
  screen stays within its group, a short press is still a click, and a drag never opens a screen.
  With the keyboard, Alt+Up and Alt+Down move the focused entry and Alt+Shift+Up or Down its whole
  group, announced to screen readers. "Reset menu order" at the foot of the menu puts everything
  back. Screens the account may not use are left out as before, and a screen added by a later
  version appears where the menu puts it.
- **Auto-refresh beside every Refresh button.** The button is now a pair: Refresh, and a menu that
  refreshes the screen every 5, 15, 30 or 60 seconds. It is off by default, the choice is remembered
  per screen on this device, and a hidden tab does not poll the instance: it refreshes the moment it
  comes back and counts from there. The "Live (5s)" switch of the Processes, Locks and Web sessions
  screens is replaced by it; Processes still polls every 5 seconds until told otherwise.
- **The host figures on the dashboard read at a glance.** The line "CPU · Memory · Fullest DB
  disk" is now three gauges: a ring that fills with the percentage, green up to 75 %, amber to 90 %
  and red above, the number beside it and what it measures under it. The "Host monitor" link stays
  in the section's heading.
- **Choose the dashboard's charts.** A Charts menu picks which charts the dashboard shows, kept per
  device: global references per second and disk I/O as before, and now message throughput per
  namespace and queued messages per namespace, cache efficiency, logical requests, routine
  references, processes and web sessions, and license use. The two interoperability charts read the
  `iris_interop_*` series of `/api/monitor` (one line per namespace whose production reports; IRIS
  publishes them once `##class(Ens.Util.Statistics).EnableSAMForNamespace()` was run there and the
  production is running, and the card says so until then); the demo's two productions report. A
  fresh device shows the two interoperability charts.
- **All 273 operations accounted for on a real IRIS.** `docs/COVERAGE.md` lists every operation of
  the specification with the screen that calls it, what IRIS for Health 2026.2 answered and whether
  the demo answers it: 139 verified on that instance (100 of the 115 reads, called with objects taken
  from its own lists and checked against the spec's schemas, and 38 writes and tasks with their
  evidence, each undone after its check), 136 called by a hand-made screen, 173 answered by the demo.
  `scripts/live/coverage.mjs` runs the read sweep; `scripts/live/sample-data.mjs` creates disabled
  sample objects (wallet, OAuth 2.0 server definition and resource server, file system access
  purpose, privileged routine, DocDB) after a create, read and delete round trip on a probe of each
  type; `scripts/coverage-doc.mjs` writes the document. The run found four new differences from the
  spec (a device's `Alias`, a task's `ExpiresDays`, a web application's `WSGIType` and an OAuth 2.0
  server definition's `ID` come in another type), a 500 for `discover=false`, and two documented
  bodies IRIS refuses.

## 1.0.1 - after a review of the online demo (27 September 2026)

- **The demo comes first.** On the online demo the sign-in page opens with the demo and says what it
  is; signing in to an IRIS instance follows. Where a screen needs a password in a JWT session
  (REST services, the Messages log), the demo says its password is `SYS` and offers it with one
  click. The README's evaluation path takes the integrity check through Databases → USER → Actions,
  not the Explorer's JSON body.
- **Colours of its own.** An ocean blue-teal primary replaces Mantine's stock indigo, dark mode moves
  from neutral grey to slate, light mode sets the cards on a cool page tone, and the header and sign-in
  page share one brand mark. Every colour role keeps WCAG AA contrast (computed first, then checked by
  axe in all four appearance modes).
- **A loading splash.** The page shows the brand mark and "Loading Aperture…" from the first paint,
  instead of staying blank while the demo starts its API mock.
- **Badges keep their whole label** in table columns ("RUNW", "SYSTEM", "Scheduled", no longer
  "RU…").
- **Accessibility.** The raw JSON panels and the Explorer's lists scroll by keyboard (axe reported
  scrollable-region-focusable on four screens); the audit now covers those screens too.
- **Smaller fixes.** The Explorer shows `/v2/database-dirs` as itself, not "s". Connections names
  the profile's default user and who is signed in. Database settings show megabytes and "Unlimited",
  "System default" or "Off" like the space card. The demo starts with two finished tasks in the Job
  Center and mappings in USER, reports the IRIS build Aperture was verified on (2026.2 Build 221U),
  and sends a global mapping's collation as IRIS does (an integer; a documented divergence from the
  spec).
- **Housekeeping.** GitHub Actions on their Node 24 releases, pinned by SHA; one concurrency helper
  (`mapLimit` in `lib/limiter.ts`); the entry chunk budget raised to 330 KB, with the reason.

## 1.0.0 - the submission (25 September 2026)

- **The log files, through a reader of Aperture's own.** The SysAdmin API has no route for
  `messages.log`, `alerts.log` or `SystemMonitor.log`. The IPM package now creates `/api/aperture`,
  a read-only `%CSP.REST` class (`ipm/cls/Aperture/API.cls`) over an Embedded Python file reader
  (`Logs.cls`): a catalogue of the log files and their rotations (wherever `ConsoleFile` puts
  messages.log), and windows of whole lines of at most 256 KiB ending at a byte offset, so a
  100 MB log pages at the same cost as a small one and nothing is read whole. A file is named by its
  catalogue id, never by a path; every route needs `%Admin_Operate:USE`. Logs → Messages log shows
  the newest window first, older ones on request, with a severity filter, the raw line of every
  entry and unstamped lines folded into the entry before them; the Logs hub has a card for it and
  says where each log comes from. nginx and the dev server proxy the path; the mock generates the
  same files with the same algorithm; `npm run verify:live` reads the catalogue and a window; the
  readiness report checks the web application and lists the files it can read. On an instance
  without the package the screen says so and nothing else depends on it. Verified on IRIS
  Community 2026.2 (CI run 36070924998): the catalogue and a 201-line window of `messages.log`
  read over HTTP, 28/28 checks. The first run had found the web application answering 404 because
  it was declared with `CSPZENEnabled="0"` (copied from the static `/aperture` application); a
  dispatch class only runs with CSP/ZEN enabled, and the readiness report now says when it is off.
- **Wallet & OAuth 2.0 (Security).** A Wallet tab: collections with their use and edit resources
  and the names and types of their secrets; create and edit a collection; add or replace a secret
  as a write-only value (`Collection.Secret`, the `%Wallet.Secret` name form) with its usage,
  allowed hosts and TLS requirement; delete either with the name typed. An OAuth 2.0 tab in the
  API's three roles: this instance as an authorization server with its registered clients, the
  servers it is a client of with each one's client configurations, and its resource servers;
  details in drawers with secrets redacted, deletes by typed name, every other write one link away
  in the Explorer. The demo seeds all of it.
- **Devices (Operations).** The devices with the instance's telnet and default-device settings,
  each one's detail, and links into the Explorer to create, edit or delete.
- **`/api/admin/v2` sends no CORS headers, by design** (InterSystems, contest announcement thread,
  22 September). The README, the Connections screen, the connections store and the nginx template
  stop advising an allow-list for a cross-origin instance and document the same-origin pattern: a
  second instance behind the same nginx under a path prefix, which a connection profile can now
  name as its base URL (`/iris-b`).
- **A two-minute evaluation path for the jury** at the top of the README; version 1.0.0 in
  `package.json` and `module.xml`.
- **Requests for curl, VS Code and Postman (Ideas Portal DPI-I-813).** The REST services drawer
  now shows what each route takes (path and query parameters, a body for a write), copies any
  route as curl and exports an application's routes as a Postman collection (format v2.1) or a
  `.http` file for the VS Code REST Client extension and JetBrains IDEs, generated from the
  `/api/mgmnt` description with parameters, types, examples and an example body from the schema
  (`routesOf` keeps the declared parameters and the path's `{name}` segments; `routeRequests`
  builds the requests). The Explorer does the same for the 273 SysAdmin operations with the values
  typed into the panel ("Request for curl, VS Code and Postman" under each operation, in three
  tabs with copy and save), and exports the whole API or a group from its header. The password is
  never written into a file: the files carry `{{username}}` and an empty `{{password}}`, curl asks
  for it; a secret typed into a body is redacted. `src/lib/requestExport.ts` holds the three
  writers, with unit tests; the demo's `/api/mgmnt` descriptions now declare parameters and bodies;
  the smoke run adds `30-request-export.png`.
- **Ideas Portal.** The README names the two "Community Opportunity" ideas Aperture implements,
  with what each asks and where it is done: DPI-I-966 (any rotated `messages.old_*` file readable
  in the portal, which the log reader and Logs → Messages log do) and DPI-I-813 (above).

### Before 1.0.0 - permission safety, REST services, read-only tabs

- **Edits send only what changed, where IRIS merges a PUT.** The review dialog now hands the write
  the changed fields. For the local database, the database configuration and the journal settings
  only those are sent: a field changed on the server since the dialog opened that you did not touch
  is kept instead of overwritten, and only a field changed on both sides stops the write. Recorded
  first on IRIS 2026.2 (`scripts/live/partial-put.mjs`): a PUT naming one field changed that field
  and no other, for each of these types and for namespaces. Users, roles, resources, services, web
  applications and TLS send the whole form until `e2e/live/writes.spec.ts` confirms their PUT
  merges too.

- **Sign-in falls back to Basic when JWT is switched off on /api/admin, as the README promised.** It
  did not: with JWT off, IRIS answers `POST /login` with a bodiless 401 naming `Basic` (it asks for a
  password before the API is reached), and Aperture fell back only on 404, so it reported a wrong
  password. A wrong password with JWT on is the same 401 naming `Bearer`: the scheme now decides,
  and a wrong password is still never tried twice. nginx and the dev server pass the scheme on as
  `X-Aperture-WWW-Authenticate` (they hide `WWW-Authenticate` to keep the browser's login dialog
  away); where it cannot be read, the error says to choose Basic. The mock can switch JWT off.
  Found on a local IRIS Community 2026.2 container; README spec finding 20.
- **An escalation role is refused when sign-in ends in Basic.** Escalation exists only at
  `POST /login`; the Basic session ran with the account's own roles while the account menu said
  "escalated to …".

- **The Explorer sends the OAuth token revocation where IRIS serves it.** The spec documents
  `POST /v2/security/oauth2/revoke`; IRIS 2026.2 has no such route (404 to every method) and serves
  the operation at `/v2/security/oauth2/server/revoke`. Found by comparing the routes `%Api.Admin`
  declares (from `/api/mgmnt`) with the spec, and checked with a GET on each path (404 against 405
  `Allow: POST`). A quirk now carries the served path; the Explorer uses it and the mock answers
  like IRIS. README spec finding 19.

- **Vitest 4.** The unit tests move from Vitest 3.2 to 4.1 (the next major, maintained since October
  2025); the configuration needed no change and all tests pass as before. Vitest 5 (September 2026)
  needs Node 22.12 or later and is the next step once it has settled.

- **The Disk I/O chart draws again.** It showed its axes and nothing else. `@mantine/charts` 8 wraps
  each area in a Fragment, and recharts 2 finds its children with its own `react-is` 18, which does
  not recognise React 19 elements, so the areas were never seen. Every `react-is` is now 19 through
  a global npm override (recharts' documented fix for React 19; an override scoped to recharts also
  reached the `prop-types` it shares with Mantine, which npm 10 rejects in `npm ci`), and an e2e test checks that
  both dashboard charts draw their series. Recharts stays on 2 (deprecated): recharts 3 under
  `@mantine/charts` 8 draws no areas either; it comes with `@mantine/charts` 9.

- **REST services: every REST application and its routes.** A new screen reads `/api/mgmnt`
  (outside the SysAdmin API): the REST web applications of the instance with their dispatch class,
  the spec-first classes no web application serves, and, for each, the routes its dispatch class
  declares (method, path, summary; searchable and exportable). Checked on the real instance:
  `/api/mgmnt` takes a password only, and the `/api/admin` token gets a 401 there, so a JWT session
  asks for the password once and keeps it in the tab's memory until sign-out; a refused password is
  forgotten at once and never retried. The Docker nginx and the dev server proxy `/api/mgmnt/`.

- **Editing a role or a user's roles shows who loses what.** The review lists, per enabled account
  the change reaches (holders of the role and of every role granting it), the privileges lost and
  gained, as `%DB_USER:W`. A privilege is only listed as lost when no other role, granted role or
  public permission still gives it, so removing %Admin_Task from %Operator does not list an account
  that also holds %Manager. It reads the accounts' roles (at most 50, eight at a time) when the
  dialog opens, from the same role model as the lock-out check.

- **A tab can be read-only.** Turn it on in the account menu or at sign-in; a READ-ONLY badge shows
  in the header, and the setting survives a reload of that tab only. The tab then sends nothing that
  changes the instance: the request middleware refuses every write before it leaves the browser
  (reads the API takes as POST, such as audit records and database info, still go through), and
  the review and confirm dialogs disable their action and explain why. The Explorer no longer asks
  for confirmation before those POST reads.

- **X.509 certificates are read at a steady pace.** The API has no batch read, so the tab reads one
  certificate per credential; it fired all of them at once. At most four are in flight now, each
  kept ten minutes, and only while the tab is shown.

- **A finished task refetches what it changed, not every screen.** Any task ending (a metrics
  lookup, an integrity check) invalidated every query. A job now records the operation that queued
  it; reads refetch nothing, database maintenance refetches databases and the dashboard, namespace
  and audit operations their screens, and an unknown operation (the Explorer can queue any) still
  refetches everything. Tasks followed from the server list are recognised by their name.

- **No change can lock everyone out of security.** Removing roles from a user, disabling or
  deleting a user, deleting a role or editing its resources or granted roles is judged first: if no
  enabled account would still hold `%All` or `%Admin_Secure:U` (directly or through granted roles,
  at any depth; escalation roles do not count), the dialog refuses and names today's
  administrators; when roles and owners cannot be read it asks for the name to be typed. "Disable
  account" used to act at once with no dialog at all; it asks now.

- **Docker: no well-known password, pinned supply chain.** The IRIS image used to un-expire every
  account and keep `_SYSTEM`/`SYS`. `npm run iris:password` now writes a generated password to
  `.secrets/iris-password` (git- and docker-ignored), compose passes it to the build as a BuildKit
  secret, and `init.script` sets it on every enabled account except `CSPSystem` (the account the
  image's own Web Gateway signs in with; it holds no role). `SYS` is refused; the password is in
  no layer, context or log. Base images are pinned by digest (`iris-community:2026.2`,
  `node:22-alpine`, nginx moved from 1.27 to `1.30-alpine`), every GitHub Action by commit, and
  the IPM installer by version (0.10.9) and SHA-256. CI generates a masked password per run. IRIS
  for Health 2026.2 is documented as a tested base with its digest. Verified locally: build log
  without the password, `SYS` refused, the portal served through the Web Gateway, 26/26 checks.

- **Basic credentials are never stored.** With "keep me signed in", a Basic session wrote
  `user:password` in Base64 to sessionStorage (finding F11 of 0.2.0, left partial). Only JWT
  sessions are persisted now, whose tokens expire and can be revoked; a reload of a Basic session
  signs it out and the sign-in page says why; credentials stored by an earlier version are dropped.

## Unreleased - checked against a real IRIS for Health 2026.2

The review below was done against the specification and the mock. This pass ran the portal
against IRIS for Health Community 2026.2 (Build 221U) and fixed what the real instance answered
differently; the evidence is in `docs/verification/`.

- **Services showed every service as disabled.** The list answers `Enabled` as a boolean and has
  no `EnabledBoolean` (the spec declares `Enabled: string` plus `EnabledBoolean`); the screen
  read only `EnabledBoolean`. The mock now serves the services of a 2026.2 container with their
  real `AutheEnabled` values and names authentication methods as IRIS does
  ("Operating System", no invented "JWT"); the contract test lists divergences per field.
- **Dashboard numbers.** Disk reads/writes and logical requests are totals since startup (the spec
  says so; the mock sent rates): the tiles and the "Disk I/O per second" chart now show rates
  derived from consecutive samples, with no rate across a restart. Cache efficiency is a ratio
  (global references per physical I/O, 680 on the test instance), not a percentage. Busy
  processes are the `{ Process, Commands }` rows IRIS sends, without its ten-row padding: the list
  showed blank rows and "10 busy" for one. The globals-and-routines panel says its values are
  totals.
- **Times from an instance in another zone were hours off.** With no zone named on the connection,
  instance times were read in the browser's zone: from New York, a London instance's tasks
  "finished in 5 hours", and the Activity screen queried the audit log five hours away from the
  change it looked for. The instance's offset is now measured from its clock and used when no
  zone is named (a named zone still wins, and knows about daylight saving; a one-time notice
  suggests naming it); the portal's own times are shown on the same clock. Checked live from
  America/New_York: 0 minutes off, with and without a named zone.
- **JWT sessions against real token rotation.** IRIS issues 60-second access tokens, revokes the
  previous access token on every refresh and revokes the whole session when a used refresh token
  comes back. A duplicated tab (which copies sessionStorage) therefore signed both tabs out within
  a minute: the copy now gives up its tokens locally (a Web Lock names the owning tab). A `401`
  for a request sent before a refresh finished is retried with the new token instead of
  refreshing again, which cascaded; token expiry is counted on the browser's clock from the
  token's lifetime. The mock rotates tokens with IRIS's lifetimes and rules.
- **The mock is held to a real instance, not only to the spec.** `iris-shapes.json` records the
  shapes (paths and types, no values) IRIS for Health 2026.2 answered with; the contract test fails
  on any field the mock invents or type it changes. Aligning the mock surfaced the licence servers'
  `KeyDirectory` (the screen showed an invented Description column), owners' `AdminOption` as
  `"0"`/`"1"`, lock `Pid` as an integer, task `Expires*` as strings and `TimePeriodEvery` as an
  integer; divergences from the spec are listed per field with their evidence.
- **SQL privileges: empty columns, and Revoke sent the wrong privilege.** IRIS answers `Object` and
  `Action` where the spec says `Name` and `Privilege`; the screen read the spec's names, showed
  empty columns and revoked `SELECT` on an empty object name. It reads either now.
- **Screens the walk against IRIS flagged**: the Logs hub read the audit log and task history for
  accounts that may not (403s in the console; its cards now query only what they may show); the
  journal settings form rendered empty and editable before the settings arrived, and its inputs
  switched from uncontrolled to controlled; a table's empty message and a Logs statistic nested
  block elements in `<p>`.
- Error texts arrive HTML-escaped inside the JSON (`&lt;INVALID OREF&gt;`); they are shown unescaped.
- **The mock answers as IRIS does**: `/info` enveloped, `/login` and `/refresh` not; errors in
  `status.errors` as `{ error, code, domain, id, params }`; a 403 with no text; a 401 with no body
  and a Bearer challenge; a 202 with the task id only in a `Location` that names `/v1`; logout
  with an empty body. The Explorer's error block read only the documented `status.Errors` and
  stayed empty against IRIS; codes already in the text are no longer repeated; a 403 on a task
  read says it needs `%Admin_Operate`.
- **Re-reading a finished task raised alerts on the instance.** IRIS logs a severity-2 alert for
  every read of an ended async task after the first, which turns the instance's system state to
  Warning. Aperture re-read them whenever a finished lookup was refetched (a remount, or any job
  finishing, which invalidated every query). Every read now goes through `readAsyncResult()`,
  which keeps the first final answer; the mock posts the same alert on a re-read, and tests assert
  the portal causes none.
- **Journal records: "first 200" showed 100.** IRIS returns half the `maxRows` it is given; the
  drawer asks for twice its page, shows one page and says when the file holds more.
- **Operators were offered Databases and met a 403.** The spec allows `%Admin_Operate` for the
  database lists; IRIS refuses them to `%Operator`. The navigation, the page badge and the mock
  follow the server.
- **Processes: the Executable column was always empty.** IRIS spells the field `EXEname` (the spec
  says `EXEName`). Elapsed time sorts by duration (`hh:mm:ss`, as IRIS writes it) instead of as text.

## Unreleased - code review

A full review of the codebase (every screen, store and the mock, with probes that reproduced
each suspected bug before it was fixed). Highlights:

- **Authentication flags were mis-numbered and dropped on save.** 2048 (LDAP) was labelled
  "Login token", 256 "LDAP", 1024 "Delegated"; the web-application and service editors rebuilt
  `AutheEnabled` from the checkboxes, silently clearing delegated, login-token, two-factor,
  Kerberos and mutual-TLS bits on any save. Fixed, and bits the form does not show are kept.
- **`/api/monitor/alerts` is a cursor** (it returns what was posted since the previous call, by
  anyone). The Host monitor polled it every 30 s and the Logs hub read it on open, emptying the
  portal's own list and taking alerts away from Prometheus/SAM. Alerts are now read on request and
  kept for the session; counts come from `iris_system_alerts_log` / `_new` in `/metrics`.
- **Redaction gaps closed:** `access_token` / `refresh_token` (a POST /login in the Explorer showed
  live tokens), strings inside secret objects, process variables named like secrets, and the
  change-review dialog.
- **Role grants use the API's shape** (`[{ Name, Permissions }]`); the mock had taught the editor
  strings. A new contract test keeps the mock honest against the specification.
- **Auditor accounts:** reading an async task needs `%Admin_Operate`; the 403 is now final (it
  was re-polled every second) and explained.
- **Reachability:** a 502/503/504 from the proxy counts as the instance being down; HTML error
  pages become one line. A network blip on reload no longer signs you out.
- **Sign-in:** passwords beyond Latin-1 no longer crash Basic authentication; JWT subjects decode
  as UTF-8; a late token refresh cannot revive a signed-out session.
- Smaller fixes: finished server tasks can be followed, database dialogs open with current
  values, Windows database paths join, two-step create/delete say what exists after a partial
  failure, TLS `VerifyPeer` 3 (mutual TLS) is editable, `ServeFiles` offers the spec's values,
  whole-name audit matching, forms no longer overwritten by background refetches, and more
  (see the commit messages).
- **Accessibility is tested, not assumed.** `e2e/a11y.spec.ts` runs axe-core (WCAG 2.1 A/AA)
  over the sign-in page and nine screens in light, dark and both high-contrast modes; serious or
  critical findings fail CI. Its first run found Mantine's default colours below 4.5:1 almost
  everywhere (white on filled red 3.3:1, light yellow badges 1.75:1, dark-scheme dimmed text
  4.0:1), icon-only pagination buttons without names, unnamed progress bars and table viewports
  keyboard users could not scroll. All fixed: `src/styles.css` now sets every filled, text,
  outline and light-colour token to the nearest shade that passes on the surfaces it sits on.
- **Deployment:** Docker Compose publishes its ports on `127.0.0.1` by default (well-known
  credentials); `APERTURE_BIND` opts out. The installer's readiness report no longer fails an
  install where Embedded Python is unavailable.

## 0.3.0

Six additions.

- **Secrets are redacted at the render boundary.** Passwords, client secrets, tokens and private
  keys are replaced before raw JSON is rendered or copied, before detail pages list fields and
  before a CSV is written; a badge says how many values were hidden. Configuration keys that only
  mention a secret word are left alone. (`src/lib/redact.ts`, unit-tested.)
- **TLS & certificates.** The TLS page gained an X.509 credentials tab: subject and issuer, the
  certificate's validity read per credential, a countdown badge (expired, expiring within 30
  days, ok), private-key presence, owners and peer names, and a type-the-alias delete.
- **Task state is verified, not assumed.** After a suspend or resume the task object and the
  task list are both re-read and the page says which one has not caught up. CI reproduced the
  behaviour another entry reported on 2026.2: `/v2/task/info` reflects the suspend at once,
  `/v2/tasks` does not. `npm run verify:live -- --mutate` (used by CI) records what your
  instance does.
- **Audit evidence for security writes.** On the Activity screen a security change can be matched
  to the `%System/%Security/<Event>` audit record that proves it; the record is shown next to
  the HTTP result and the row keeps the audit index. The demo instance writes audit records for
  its own mutations so the flow works without an IRIS.
- **Logs hub.** One screen for the contest's sixth area: audit log, journal, `alerts.log`, task
  history and this tab's changes, each with counts and the latest entry, plus an honest list of
  the logs no API route reaches.
- **README maps the six contest areas** to screens and states each area's boundary.
- **Found by the new probe on IRIS 2026.2:** an operation that declares an optional request body
  answers 415 when none is sent. Task suspend, database mount and truncate, journal integrity
  check and the Explorer now send `{}` with `Content-Type: application/json`
  (`optional-body-415` in `src/lib/quirks.ts`).

## 0.2.0 - release candidate for the contest submission

### Correctness

- Leaving the demo now stops the mock worker and unregisters its service worker, so a real
  instance is never answered with fixtures once you sign in to one.
- The query cache, activity log, jobs, metric history and reachability are reset on logout
  and on a sign-in to a different instance.
- The retry after a JWT refresh runs the same bookkeeping as a first response: jobs from a
  `202` are registered, writes are recorded once; request bookkeeping is dropped on network
  errors; bodies are buffered only for JWT sessions.
- The portal's `x-aperture-*` metadata headers are stripped before dispatch: remote instances
  see no custom headers and no CORS preflight.
- Accounts without `%Admin_Operate` land on the first screen they can use instead of a
  Dashboard of 403s.
- A finished job no longer forces a `/info` round trip; the Explorer confirms every mutating
  call and refreshes the hand-crafted screens after a write; change review re-reads the object
  at apply time; task query keys no longer overlap.
- Activity export works in every browser; switching connections revokes the old refresh token;
  byte sizes use binary labels (KiB, MiB, GiB) and never print `undefined`.

### Operator conveniences

- Tables: filter, sort and page live in the URL when keyed (share a link, Back restores the
  view), column choices and page size are remembered, the filter is debounced, "no rows" and
  "nothing matches" are distinct, clickable rows are keyboard buttons with names, and every
  keyed table exports its filtered rows as CSV (RFC 4180, formula-injection safe).
- Browser-tab titles carry the page, the instance and its LIVE flag.
- Connection profiles carry a colour (bar under the header, swatch in the chip) and an
  optional IANA time zone; timestamps are shown verbatim and relative times are exact when the
  zone is named (`docs/ARCHITECTURE.md` §2.10).
- Modals no longer close on a stray click outside; dashboard history survives a reload.

### Appearance and accessibility

- Appearance menu: light / dark / system, plus an independent contrast axis (system / normal /
  high) applied before the first paint; high contrast switches badges and alerts to solid or
  outlined variants and raises borders and focus rings.
- Light-mode secondary text raised from 3.3:1 to 7:1; inline opacities replaced by tokens.
- Chart palettes are validated by a unit test against their surfaces; series carry dash
  patterns; animations respect `prefers-reduced-motion`; forced-colors handled.
- Live regions for loading and error states; tooltips reachable by keyboard.

### Build, deployment, CI

- The OpenAPI operation index left the entry chunk (loaded when idle or on first ⌘K); a
  bundle guard in CI keeps it out. The spec index is deterministic (SHA-256 provenance).
- CI runs `prettier --check`, verifies the committed `www/` build is current, uses least
  privilege and one queue per branch; only the Pages deployment keeps a serial queue.
- nginx sends `Content-Security-Policy`, `X-Content-Type-Options` and `Referrer-Policy`;
  `IRIS_ALLOWED_ORIGINS` allow-lists further instances for direct browser calls.
- Docker build context excludes docs, workflows and tests; the IRIS image says out loud that it
  un-expires every account (development image).
- Whole-repository Prettier format (one isolated commit; see `.git-blame-ignore-revs`).

### Repository

- Removed the standalone Mermaid file (the diagram lives in `docs/ARCHITECTURE.md`) and the
  unused `QueryBoundary` component.
- The GitHub Pages deployment is opt-in: `deploy-demo` runs only when the repository variable
  `DEPLOY_DEMO` is `true`, so a private repository gets a skipped job instead of a failed run.
  Every run still attaches the demo build as the `demo-site` artifact.

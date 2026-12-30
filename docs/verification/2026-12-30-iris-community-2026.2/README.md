# IRIS 2026.2, 30 December 2026

Run for release 1.7.6 on throwaway containers of the image built from it, on
`intersystems/iris-community:2026.2` (Build 221U).

| What | Result |
| --- | --- |
| [`write-forms.json`](write-forms.json), by `e2e/live/write-forms.spec.ts` | every form and button that sends a POST or PUT clicked once in Chromium, except the activation of a licence key, which only the demo gets: 18 of 18 steps passed. The file lists the writes IRIS accepted, the same as on 28 December |
| `scripts/live/write-contract.mjs --mutate --check` | the recorded contract of 154 writes holds |
| `scripts/live-check.mjs --mutate` | 31 of 31 |
| `scripts/live-check.mjs` through the portal's own image (nginx 1.31.11), and without it | 28 of 28 each |
| `e2e/live/sign-out.spec.ts`, `sql.spec.ts`, `walk.spec.ts`, `similar.spec.ts` | passed; the walk as an operator skipped itself, having no such account |
| `e2e/live/productions.spec.ts`, with the production described below | 2 of 2: the production and its failing host, and a host stopped and started again |
| `scripts/live/rotation-check.mjs` | the wording index survives the rotation of `messages.log` |
| `scripts/live/refused-password.sh` | 7 of 7 |
| A password changed in IRIS, then a restart | the new password signs in, the old one does not |
| A container without `IRIS_PASSWORD` | `SYS` signs in, and the log warns of it |
| Update from 1.7.5 by IPM inside its container | a role and 447 indexed log entries are kept |
| Removal as the README describes it | the page, the classes and the wording index are gone |

The checks of the pages, the forms and the API ran before the last mends, those after a security audit; the section
"After the security audit" below says what was repeated on them. Those of nginx, the container, the
contract, the update and the removal ran before its last changes, which touch only the pages. The forms and the other
browser checks ran with the development server in front of IRIS, the rest by script. A production with real hosts was not tried
this time.

## After the security audit

The last mends touch the pages only. On a new container of 2026.2 built with them:

| What | Result |
| --- | --- |
| `scripts/live-check.mjs --mutate` | 31 of 31 |
| `e2e/live/sign-out.spec.ts`, `sql.spec.ts`, `similar.spec.ts`, and `walk.spec.ts` as an administrator | passed |

One change came after these runs: which part of an address with a port is hidden, and which numbers. With it in, on new
containers of IRIS for Health:

| What | 2026.2 | 2026.3 |
| --- | --- | --- |
| A production with four hosts and ten invented passwords: the page, the event logs, the settings, the CSV files | 38 looks, none found | 38 looks, none found |
| Productions, with a host stopped and started | 2 of 2 | 2 of 2 |
| Numbers in the CSV files of the wallet and of an SQL answer | as on the page | not run |
| Contract check | 154 of 154 | not run |
| Write forms | 16 of 18 in one run | not run |

Of the two write forms that failed in that run, the TLS form passed alone: the test loads its page twice about 50 seconds after
the sign-in, and the tab then asks to sign in again, as it did before these mends. The other is the count of all writes, which
starts anew after a failure.

That a link cannot lead a request out of its API was tried before that change, with two instances behind one nginx and 16 crafted
links: no request with credentials reached the other instance. Before the mend, between 14 and 29 did.

Not repeated after the last mends: the forms and the contract on 2026.3, the update from 1.7.5, and the
container's start.

## IRIS 2026.3 and IRIS for Health 2026.2

| | IRIS 2026.3 (`iris-community:latest-cd`, 30 December) | IRIS for Health 2026.2 |
| --- | --- | --- |
| State of the release | before the mends after the security audit | before the three mends that came before those |
| `scripts/live-check.mjs --mutate` | 28 of 28; one more skipped itself, finding no task to suspend | 31 of 31 |
| `productions.spec.ts` with `scripts/live/lab.mjs` | 2 of 2 | 2 of 2 on the second run: in the first the production had only just started |
| `similar`, `sql`, `walk` as an administrator | passed | passed |
| A dismounted and a read-only database | both reported | both reported |

On 2026.3 a host that is stopped or started answers with lines of `Ens.Director` before the JSON (`docs/SPEC_FINDINGS.md`).
Until this was mended the page said there that the request did not reach IRIS, although the host had stopped.

## Secrets in what IRIS says about a production

`/api/interop-editors` was asked about a production made for this, with invented passwords in the settings that take free
text, in a comment and in the production's own description, and with an SQL operation that fails. IRIS returned them all in
clear, in these forms:

| Where | How IRIS holds it |
| --- | --- |
| `ExtraHeaders` (`EnsLib.HTTP.OutboundAdapter`) | `Name:value` pairs, separated by commas; a piece without a colon belongs to the pair before it |
| `ProducerConfig`, `ConsumerConfig` (Kafka) | a JSON text; `sasl.jaas.config` in it holds `password="..."` |
| `ConnectionAttributes` (SQL) | `user=x;password=y`, a value with a `;` in quotes or braces |
| `DSN`, `URL`, `ProxyServer` | an address that may hold `password=`, a key or `user:password@` |
| the event log of the SQL operation, and so the last error in the list of hosts | `... to work with a JDBC DSN : jdbc:postgresql://db.test:5432/lab?user=probe&password=..., %QuitTask=` |
| a host's comment, and its copy in the settings; the description of the production | as it was written |

A host that cannot connect says why after its address. Seen on both versions, with a production of three SQL hosts:

```
ERROR <Ens>ErrOutConnectFailed: ODBC Connect failed for 'Driver=X;Server=db.test;Uid=u;Pwd=...' / '' with error ERROR #6022:
Gateway failed: DSN SQLConnect, with timeout of 15 failed:   SQLState: (00000) NativeError: [0] Message: [iODBC][Driver
Manager]X: cannot open shared object file: No such file or directory
```

The page and the CSV files show the reason and not the password, also for a password that itself holds
`' / '' with error `, which IRIS repeats as it is. The form for a named connection, `'name' (address) / 'credentials'`, and the
sentence for an exception were taken from the source of `EnsLib.SQL.Common`, not seen. Of 14,112 made-up
texts none shows anything of its password, and the 10,080 of them that give a reason in one of these sentences all keep it.

A browser then went through the page of the release, on the same IRIS, and looked for the invented passwords in the page's
source and in every file, 25 looks in all. None was there; the same walk on the image of 1.7.5 found one in 13 of the 25:

- the list of productions; the production with its hosts, comments and last errors, and its CSV file;
- for each of three hosts, the tabs Event log, Messages, Queue, Connections and Settings, and the CSV file of each table that had
  rows; a search of the settings for the password finds nothing;
- the Activity screen and the browser's storage.

After the mends that came before the security audit the walk was repeated on 2026.2, where one CSV file less had rows (24 looks), and the page of the three SQL
hosts was looked at on 2026.2 and 2026.3 (11 looks each). None showed a password.

Unit tests plant a password in the answer and in the error of each of the 11 requests of this API, and check that the API has
one way in. 7,680 made-up texts (12 names, 16 kinds of value, 10 kinds of list, `=` and `:`) show nothing of theirs.
None of the 39,462 default values of the properties of IRIS's own interoperability classes changes, unless the property's
own name says that it is a secret.

## A database that is not mounted

With one database dismounted and one marked read-only, `GET /v2/database-dirs` answered `"Status":"Dismounted"` and
`"Status":"Mounted/R"`, without a field `Mounted` or `ReadOnly`; IRIS's libraries are `Mounted/R` too. The Health check of
the release says "N2LAB is not mounted" (critical) and "N2RO is read-only" (warning), and nothing about the others. That of
1.7.5 says neither. A third database, on another server but with the path of the dismounted one, is not taken for it.

A mirror could not be made: IRIS answers "ERROR #2099: Mirroring is unavailable for current license". That a mirrored
database may be read-only rests on the specification (`Mirrored` in the list) and on unit tests.

## The first start of a container

| | Image of 1.7.5 | Image of 1.7.6 |
| --- | --- | --- |
| `System appears to have failed over from node ...` in `messages.log` and `alerts.log` | at the first start | not there |

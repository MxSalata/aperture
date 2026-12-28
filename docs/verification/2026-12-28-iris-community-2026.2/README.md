# IRIS 2026.2, 28 December 2026

Run for release 1.7.5 on throwaway containers of the image built from it, on
`intersystems/iris-community:2026.2` (Build 221U). What `/logout` takes, and the gateway without a restart of Apache,
were tried on IRIS for Health Community 2026.2, the same build.

| What | Result |
| --- | --- |
| [`write-forms.json`](write-forms.json), by `e2e/live/write-forms.spec.ts` | every form and button that sends a POST or PUT clicked once in Chromium, except the activation of a licence key, which only the demo gets: 18 of 18 steps passed. The file lists the writes IRIS accepted. |
| `scripts/live/write-contract.mjs --mutate --check` | the recorded contract of 154 writes holds |
| `scripts/live-check.mjs --mutate` | 31 of 31 |
| `e2e/live/sign-out.spec.ts` | passed: a tab idle for longer than its access token lives signs out, IRIS refuses its refresh token afterwards, and another session of the same account goes on |
| `scripts/live/refused-password.sh` | 7 of 7: `SYS` works neither for `_SYSTEM` nor for `CSPSystem` after a refused password, after a valid one on the same data, and on data of an older version, and the Web Gateway goes on answering; a gateway without its password is put right, a stop does not wait for that, and one that cannot be put right makes the container unhealthy; an IRIS whose terminal asks for a password is healthy, but not while `SYS` works for `CSPSystem`. The start-up scripts of 1.7.4 fail it: `CSPSystem` with `SYS` is let in (403, for want of a role) |
| Update from 1.7.4 | by IPM inside its container, with a role and 446 indexed log entries, all kept; and its durable directory taken over by the new image: the role is kept, `SYS` stops working for `CSPSystem`, and the gateway goes on |
| A CSV export of 20 cells, 16 of them with a formula inside, opened in LibreOffice Calc 24.2 | no formula, whether it is read as separated by comma, semicolon or tab. The export of 1.7.4 gave 7 formulas with semicolons and 3 with tabs |
| 14 rows that start with a negative number and go on with text such as `3+1`, opened there with Polish settings | no formula, but none before the change either: LibreOffice leaves `-5,3+1` a text. Excel, which may read it as a formula, was not tried |

The forms and the sign-out ran in a browser with the development server in front of IRIS, the rest by script.

## Two sessions that cross at a sign-out

The page of the release in Chromium, with IRIS behind a proxy that played two instances, A and B. It held one answer of
A back until the tab had signed out of A and in to B, with another account.

| Held back by A | Page of 1.7.4 | Page of 1.7.5 |
| --- | --- | --- |
| a 401 to a request | the request went to A again, with B's token | nothing went to A |
| the fresh token a request was waiting for | the request went to A with B's token or, with JWT off at B, with the user name and password for B | only that token went back to A, to end it |
| the fresh token asked for after a 401 | the account at B was signed out | the session at B went on |
| the result of an SQL statement | the statement was in the history of the account at B | it was not |

## What `POST /logout` takes

Asked by script, before deciding whether a sign-out needs a fresh token first. Access tokens live 60 seconds and
refresh tokens 15 minutes here.

| Sent with | Answer | Afterwards |
| --- | --- | --- |
| the session's access token, 63 s, 330 s and 840 s after the sign-in | 200 | its refresh token is refused; that of a session of the same age that nobody signed out of still works |
| an access token that a refresh has replaced | 200 | the new pair is refused too |
| the session's access token, 16 minutes after the sign-in | 401 | the session had ended by itself |
| the access token of a session signed out of before, a made-up token, no `Authorization`, or a user name and password | 401 | |

## The Web Gateway after a new password for `CSPSystem`

IRIS writes the password into `[LOCAL]` of the gateway's `CSP.ini` in the same second. The connections the gateway has
stay open. A new one was refused until Apache had restarted gracefully, and the browser got HTTP 500; 70 seconds of
waiting did not help. After the restart every request was answered.

So a start that changes the password has a short gap. With 40 clients asking without a pause from the first moment, the
answers of its first two seconds were HTTP 500, and none after them; with one client it was one answer. A start that
changes no password had no such answer.

What came of it when something went wrong, first with a start that only changes the password and restarts Apache, then
with the start of the release, which asks the gateway afterwards (`/api/admin/info`, without a user name):

| Case | A start that does not ask | The start of the release |
| --- | --- | --- |
| `CSP.ini` holds another password than IRIS | HTTP 500 after every start, container healthy | another password, the gateway answers, healthy |
| data of an older version, `CSP.ini` mounted read-only | HTTP 500 after every start, container healthy | the gateway goes on with `SYS`; the log says so, and the container is unhealthy |
| `CSP.ini` belongs to root, or nobody may write it | when it starts, IRIS puts a file of its own in its place, so the script finds one it can write: no harm | the same; only a mounted file stays as it is |
| IRIS's terminal asks for a password (operating-system authentication off), `CSPSystem` has `SYS` | no word about it, container healthy | the log says so, and the container is unhealthy, also with `/api/admin` closed to passwords |
| the same terminal, `CSPSystem` has another password | healthy | healthy |
| a tenth of a processor (`--cpus 0.1`) | signs in about 70 s after the start | the same |

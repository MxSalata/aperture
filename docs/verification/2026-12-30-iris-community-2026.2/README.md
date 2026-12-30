# IRIS 2026.2, 30 December 2026

Run for release 1.7.6 on throwaway containers of the image built from it, on
`intersystems/iris-community:2026.2` (Build 221U).

| What | Result |
| --- | --- |
| [`write-forms.json`](write-forms.json), by `e2e/live/write-forms.spec.ts` | every form and button that sends a POST or PUT clicked once in Chromium, except the activation of a licence key, which only the demo gets: 18 of 18 steps passed. The file lists the writes IRIS accepted, the same as on 28 December |
| `scripts/live/write-contract.mjs --mutate --check` | the recorded contract of 154 writes holds |
| `scripts/live-check.mjs --mutate` | 31 of 31 |
| `scripts/live-check.mjs` through the portal's own image (nginx 1.31.11), and without it | 28 of 28 each |
| `e2e/live/sign-out.spec.ts`, `sql.spec.ts`, `walk.spec.ts`, `similar.spec.ts` | passed; one step of the last two skipped itself |
| `scripts/live/rotation-check.mjs` | the wording index survives the rotation of `messages.log` |
| `scripts/live/refused-password.sh` | 7 of 7 |
| A password changed in IRIS, then a restart | the new password signs in, the old one does not |
| A container without `IRIS_PASSWORD` | `SYS` signs in, and the log warns of it |
| Update from 1.7.5 by IPM inside its container | a role and 447 indexed log entries are kept |
| Removal as the README describes it | the page, the classes and the wording index are gone |

The forms and the other browser checks ran with the development server in front of IRIS, the rest by script. IRIS for
Health, a production with real hosts on this build, and IRIS 2026.3 were not tried this time.

## Secrets inside a production's settings

`/api/interop-editors` was asked for the hosts of a production made for this, with invented passwords in the settings
that take free text. IRIS returned them in clear, in these forms:

| Setting | How IRIS holds it |
| --- | --- |
| `ExtraHeaders` (`EnsLib.HTTP.OutboundAdapter`) | `Name:value` pairs, separated by commas; a piece without a colon belongs to the pair before it |
| `ProducerConfig`, `ConsumerConfig` (Kafka) | a JSON text; `sasl.jaas.config` in it holds `password="..."` |
| `ConnectionAttributes` (SQL) | `user=x;password=y` |
| `DSN`, `URL` | an address that may hold `password=` or a key |

Of the 142 settings of its three hosts, Aperture hides 7 secrets and changes nothing else. None of the default values of
the 481 settings of IRIS's own hosts changes.

## A new container's first Health check

| | Image of 1.7.5 | Image of 1.7.6 |
| --- | --- | --- |
| `System appears to have failed over from node ...` in `messages.log` and `alerts.log` | at the first start | not there |

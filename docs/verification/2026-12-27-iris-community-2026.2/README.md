# IRIS Community 2026.2, 27 December 2026

Run for release 1.7.4 on throwaway containers of `intersystems/iris-community:2026.2` (Build 221U).

| What | Result |
| --- | --- |
| [`write-forms.json`](write-forms.json), by `e2e/live/write-forms.spec.ts` | every form and button that sends a POST or PUT clicked once in Chromium: 18 of 18 steps passed. The file lists the writes IRIS accepted. |
| `scripts/live/write-contract.mjs --mutate --check` | the recorded contract of 154 writes holds on the image built from this release |
| `scripts/live/rotation-check.mjs`, 12,000 entries | see below |
| `scripts/live-check.mjs --mutate` | 31 of 31 |
| Package | clean install by the image build and by IPM on an existing IRIS; upgrade by IPM from 1.7.3 with a role, a resource and 12,005 indexed entries, all kept |

## A large log rotates

Entries with the same wording, the dearest case for the vector index. Journal is what the instance wrote during the
call.

| | 1.7.3, 12,000 entries | 1.7.4, 14,000 entries |
| --- | --- | --- |
| First refresh after the rotation | HTTP 504 after 60 s, rolled back | 0.04 s |
| Journal | about 2 GB | 12 kB |
| Rotated log deleted: index built again from the 12,000 entries of another log | never: its entries stayed listed | about 1.5 s for each call of 4,000 entries, 14 MB for two calls |

An instance of 1.7.3 left stuck that way was upgraded by IPM: its next refresh took the new log up in 0.13 s and kept the
12,000 entries. Killed in the middle of a rebuild (`docker kill`), an instance went on from where it was after its start
and ended with each of the 12,000 entries once.

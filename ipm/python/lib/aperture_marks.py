"""Which log file each watermark of the wording index belongs to now, for Aperture.LogIndex.

The rows of the index are filed under a key, one per file read, never under the file's name: IRIS
rotates messages.log by renaming it, and the entries of the renamed file stay where they were, byte
for byte. So a rotation is a watermark whose file has another path, found again by the hash of the
file's first bytes, and no row of the index is touched. That matters because deleting a row from an
HNSW index is slow and writes far more journal than adding one does.

A key with no file left (the log was deleted, or cut short) has rows nobody can open. They are left
out of every answer at once, and the index is emptied and built again from the files once they are a
tenth of it: about a second for 4,000 entries, against minutes to delete them one by one.
"""

import hashlib
import os

HEAD = 512
"""Bytes at the start of a file that tell it from another one of the same name."""

SHARE = 10
"""The index is built again once one row in SHARE belongs to no file."""


def signature(path, length=HEAD):
    """SHA-256, hexadecimal, of the first `length` bytes of the file."""
    with open(path, "rb") as handle:
        return hashlib.sha256(handle.read(length)).hexdigest()


def match(files, marks):
    """The watermark of each file, as `{file id: mark}`, and the keys of the marks with no file.

    `files` are the catalogue's entries, `marks` dicts with key, path, signature, indexedTo and
    bytes (the file's size when it was last read). A mark fits a file that begins with the same
    bytes and is at least as long as what was indexed of it. The file at the mark's own path comes
    first; then the marks left over look for theirs under another name, where the first bytes must
    be HEAD bytes long to prove anything.
    """
    present = []
    for f in files:
        try:
            present.append((f, os.path.getsize(f["path"])))
        except OSError:
            continue

    def fits(mark, f, size):
        length = min(HEAD, mark["bytes"])
        if size < max(mark["indexedTo"], length):
            return False
        try:
            return signature(f["path"], length) == mark["signature"]
        except OSError:
            return False

    live = {}
    left = sorted(marks, key=lambda m: m["indexedTo"], reverse=True)
    for same_path in (True, False):
        for f, size in present:
            if f["id"] in live:
                continue
            for mark in left:
                known = mark["path"] == f["path"] if same_path else mark["bytes"] >= HEAD
                if known and fits(mark, f, size):
                    live[f["id"]] = mark
                    left.remove(mark)
                    break
    return live, [m["key"] for m in left]


def hidden(counts, live):
    """How many of the rows `counts` (`{key: rows}`, the keys in upper case as SQL groups them) belong to no file."""
    keys = {m["key"].upper() for m in live.values()}
    return sum(n for key, n in counts.items() if key not in keys)


def rebuild_due(counts, live):
    gone = hidden(counts, live)
    return gone > 0 and gone * SHARE >= sum(counts.values())

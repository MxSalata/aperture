/// The index behind "Similar entries" in the Messages log: the entries of messages.log and its
/// rotations with the vector of their wording, in Aperture.LogLine under an HNSW index, and a
/// watermark per file in Aperture.LogIndexFile. The vectors come from
/// ipm/python/lib/aperture_vectors.py (module.xml copies it to {$mgrdir}aperture-python/), the same
/// arithmetic the demo runs in TypeScript.
///
/// Bounded and incremental: a file is first indexed from its newest FIRSTTAIL bytes, then only
/// what was appended since, at most MAXBYTESPERCALL bytes and MAXLINESPERCALL entries per call
/// (each entry is one HNSW insert). The rows are filed under a key of their own, so a rotation only
/// moves a watermark to the file's new name, and rows whose file is gone are left out of every
/// answer until the index is built again from the files (ipm/python/lib/aperture_marks.py): no
/// row is ever deleted through the HNSW index, which is slow and floods the journal. A query reads one entry from its file at the offset it
/// was given, vectorises it and asks SQL for the TOPK nearest by VECTOR_COSINE. Nothing here
/// reads outside the catalogued files, and nothing writes outside the two tables. The SQL runs
/// without the caller's table privileges (ipm/python/lib/aperture_sql.py): the routes have
/// already checked %Admin_Operate, which is all an operator account brings.
Class Aperture.LogIndex
{

Parameter DIMS = 256;

/// Bytes of one file one refresh indexes at most; the rest waits for the next call.
Parameter MAXBYTESPERCALL = 2097152;

/// Entries one refresh indexes at most, over all files.
Parameter MAXLINESPERCALL = 4000;

/// The tail a file is first indexed from; what lies before it is never indexed.
Parameter FIRSTTAIL = 8388608;

/// Neighbours a query considers; the summary counts within them.
Parameter TOPK = 250;

/// Cosine similarity from which two entries count as the same message.
Parameter SAME = 0.9;

Parameter MAXTEXT = 2000;

Parameter MAXTEMPLATE = 1000;

/// Seconds a refresh waits for another one to finish before it answers `busy`.
Parameter REFRESHWAIT = 20;

/// Seconds emptying the index waits for the searches that are reading it.
Parameter ROWSWAIT = 5;

/// Where module.xml copies ipm/python/lib/ (aperture_vectors.py).
ClassMethod PythonDir() As %String
{
    Quit ##class(%File).NormalizeDirectory("aperture-python", ##class(%File).ManagerDirectory())
}

/// JSON: what is indexed, per file and in total, and whether a refresh has work to do. `hidden`
/// counts the rows whose file is gone.
ClassMethod Status() As %String
{
    Quit ..StatusPython(..PythonDir(), ##class(Aperture.Logs).Catalog(), ..#MAXBYTESPERCALL, ..#MAXLINESPERCALL, ..#FIRSTTAIL, ..#DIMS)
}

/// JSON: indexes what was appended since the last call, within the bounds above. One refresh at a
/// time: a second caller waits for the first, then finds little or nothing left to index. If the
/// first is still running after REFRESHWAIT seconds, the answer adds nothing and says `busy` and
/// `stale`, so the caller asks again.
ClassMethod Refresh() As %String
{
    Lock +^Aperture.LogIndex:..#REFRESHWAIT
    If '$Test Quit {"files":[], "lines":0, "indexedAt":"", "stale":true, "busy":true}.%ToJSON()
    Try {
        Set answer = ..RefreshPython(..PythonDir(), ##class(Aperture.Logs).Catalog(), ..#MAXBYTESPERCALL, ..#MAXLINESPERCALL, ..#FIRSTTAIL, ..#MAXTEXT, ..#MAXTEMPLATE, ..#DIMS)
    } Catch ex {
        Lock -^Aperture.LogIndex
        Throw ex
    }
    Lock -^Aperture.LogIndex
    Quit answer
}

/// JSON: the entry at `offset` of the catalogued file at `path` (id `file`), the entries worded
/// most like it with their score, and a summary; `{error, status}` when no entry starts there.
ClassMethod Similar(file As %String, path As %String, offset As %Integer, limit As %Integer = 20) As %String
{
    // Shared: any number of searches at once, none while Clear empties the index.
    Lock +^Aperture.LogIndexRows#"S":..#ROWSWAIT
    If '$Test Quit {"error":"The wording index is being emptied; try again", "status":503}.%ToJSON()
    Try {
        Set answer = ..SimilarPython(..PythonDir(), ##class(Aperture.Logs).Catalog(), file, path, offset, limit, ..#TOPK, ..#SAME, ..#DIMS, ..#MAXTEXT)
    } Catch ex {
        Lock -^Aperture.LogIndexRows#"S"
        Throw ex
    }
    Lock -^Aperture.LogIndexRows#"S"
    Quit answer
}

/// Empties both tables: before an uninstall, or to start over. The watermarks go first: rows
/// without one count as rows of no file, so a stop in between leaves nothing that looks indexed.
/// It is a kill of whole globals, a few journal records whatever the number of rows.
ClassMethod Drop() As %Status
{
    Do ##class(Aperture.LogIndexFile).%KillExtent()
    Do ##class(Aperture.LogLine).%KillExtent()
    Quit $$$OK
}

/// Drop, once no search is reading the rows; 0 when one still is after ROWSWAIT seconds.
ClassMethod Clear() As %Boolean
{
    Lock +^Aperture.LogIndexRows:..#ROWSWAIT
    If '$Test Quit 0
    Try {
        Do ..Drop()
    } Catch ex {
        Lock -^Aperture.LogIndexRows
        Throw ex
    }
    Lock -^Aperture.LogIndexRows
    Quit 1
}

/// The watermarks for aperture_marks.match, as JSON.
ClassMethod Marks() As %String [ Language = python ]
{
    import json
    import aperture_sql as sql

    return json.dumps([
        {"key": row[0], "path": row[1] or "", "signature": row[2] or "", "indexedTo": int(row[3] or 0),
         "bytes": int(row[4] or 0), "indexedAt": row[5] or ""}
        for row in sql.rows("SELECT LogFile, Path, Signature, IndexedTo, Bytes, IndexedAt FROM Aperture.LogIndexFile")
    ])
}

ClassMethod StatusPython(pydir, catalog, maxbytes, maxlines, firsttail, dims) As %String [ Language = python ]
{
    import json
    import os
    import sys

    pydir = str(pydir)
    if pydir not in sys.path:
        sys.path.insert(0, pydir)
    import aperture_marks
    import aperture_sql as sql
    import iris

    files = [f for f in json.loads(str(catalog)) if f.get("kind") == "messages"]
    live, _ = aperture_marks.match(files, json.loads(iris.cls("Aperture.LogIndex").Marks()))
    counts = {row[0].upper(): int(row[1]) for row in sql.rows("SELECT LogFile, COUNT(*) FROM Aperture.LogLine GROUP BY LogFile")}
    hidden = aperture_marks.hidden(counts, live)
    rebuild = aperture_marks.rebuild_due(counts, live)
    out = []
    pending = 0
    for f in files:
        try:
            size = os.path.getsize(f["path"])
        except OSError:
            continue
        mark = live.get(f["id"])
        if mark and not rebuild:
            todo = max(0, size - mark["indexedTo"])
        else:
            todo = min(size, int(firsttail))
        pending += todo
        out.append({
            "id": f["id"],
            "current": bool(f.get("current")),
            "size": int(size),
            "indexedTo": mark["indexedTo"] if mark else 0,
            "lines": counts.get(mark["key"].upper(), 0) if mark else 0,
            "indexedAt": mark["indexedAt"] if mark else "",
            "pending": int(todo),
        })
    return json.dumps({
        "files": out,
        "lines": sum(counts.values()) - hidden,
        "hidden": hidden,
        "stale": pending > 0 or rebuild,
        "pendingBytes": int(pending),
        "maxBytesPerCall": int(maxbytes),
        "maxLinesPerCall": int(maxlines),
        "firstTail": int(firsttail),
        "dims": int(dims),
        "index": "HNSW",
        "distance": "cosine",
    })
}

ClassMethod RefreshPython(pydir, catalog, maxbytes, maxlines, firsttail, maxtext, maxtemplate, dims) As %String [ Language = python ]
{
    import datetime
    import json
    import os
    import secrets
    import sys

    pydir = str(pydir)
    if pydir not in sys.path:
        sys.path.insert(0, pydir)
    import aperture_marks
    import aperture_sql as sql
    import aperture_vectors as av
    import iris

    maxbytes, maxlines, firsttail = int(maxbytes), int(maxlines), int(firsttail)
    maxtext, maxtemplate, dims = int(maxtext), int(maxtemplate), int(dims)
    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    insert = ("INSERT INTO Aperture.LogLine (LogFile, ByteOffset, Stamp, Severity, Category, Entry, Template, Embedding) "
              "VALUES (?, ?, ?, ?, ?, ?, ?, TO_VECTOR(?, DOUBLE, %d))" % dims)

    def line_start(handle, position):
        """`position` moved forward to the start of the next whole line (0 stays 0)."""
        if position <= 0:
            return 0
        handle.seek(position - 1)
        if handle.read(1) == b"\n":
            return position
        cut = handle.read(65536).find(b"\n")
        return position + cut + 1 if cut >= 0 else position + 65536

    files = [x for x in json.loads(str(catalog)) if x.get("kind") == "messages"]
    live, gone = aperture_marks.match(files, json.loads(iris.cls("Aperture.LogIndex").Marks()))
    counts = {row[0].upper(): int(row[1]) for row in sql.rows("SELECT LogFile, COUNT(*) FROM Aperture.LogLine GROUP BY LogFile")}
    waiting = False
    if aperture_marks.rebuild_due(counts, live):
        if int(iris.cls("Aperture.LogIndex").Clear()):
            live, gone = {}, []
        else:
            waiting = True
    for key in gone:
        # The rows stay, hidden, until the index is built again.
        sql.rows("DELETE FROM Aperture.LogIndexFile WHERE LogFile = ?", key)

    report = {"files": [], "lines": 0, "indexedAt": now}
    budget = maxlines
    for f in files:
        fid, path = f["id"], f["path"]
        try:
            size = os.path.getsize(path)
            sig = aperture_marks.signature(path)
        except OSError:
            continue
        mark = live.get(fid)
        fresh = mark is None
        entry = {"id": fid, "added": 0, "indexedTo": mark["indexedTo"] if mark else 0, "size": int(size)}
        if budget <= 0:
            entry["pending"] = int(min(size, firsttail) if fresh else size - entry["indexedTo"])
            report["files"].append(entry)
            continue
        with open(path, "rb") as handle:
            start = line_start(handle, max(0, size - firsttail)) if fresh else mark["indexedTo"]
            end = min(size, start + maxbytes)
            handle.seek(start)
            data = handle.read(max(0, end - start))
        cut = data.rfind(b"\n")
        if cut < 0:
            # No whole line yet (a line still being written): nothing to index this time.
            data, end = b"", start
        else:
            data, end = data[:cut + 1], start + cut + 1
        if fresh:
            # Before its entries: a refresh that stops halfway goes on from here, and the entries it
            # had added are refused as duplicates.
            key = "%s#%s" % (fid[:100], secrets.token_hex(4))
            sql.rows(
                "INSERT INTO Aperture.LogIndexFile (LogFile, Path, Signature, IndexedTo, Bytes, Lines, IndexedAt) VALUES (?, ?, ?, ?, ?, ?, ?)",
                key, path, sig, int(start), int(size), 0, now)
        else:
            key = mark["key"]
        lines = []
        position = start
        for raw in data.split(b"\n")[:-1]:
            text = raw.decode("utf-8", errors="replace")
            lines.append((position, text[:-1] if text.endswith("\r") else text))
            position += len(raw) + 1
        entries = av.group_entries(lines)
        added = 0
        indexed_to = end
        for i, e in enumerate(entries):
            if budget <= 0:
                indexed_to = e["offset"]
                break
            text = e["text"][:maxtext]
            template = av.normalise(text)
            if not template:
                continue
            vector = av.literal(av.vectorise(text))
            try:
                sql.rows(insert, key, int(e["offset"]), e["time"], int(e["severity"]), e["category"][:64],
                         text, template[:maxtemplate], vector)
                added += 1
                budget -= 1
            except sql.SQLError as error:
                # Already indexed (the unique index refused it): the watermark was behind, move on.
                # Anything else stops the refresh before the watermark passes the entry.
                if error.sqlcode != sql.DUPLICATE:
                    raise
        # The path too: after a rotation this is where the file is now. The signature: a file that was
        # shorter than the bytes it is made of has grown.
        sql.rows(
            "UPDATE Aperture.LogIndexFile SET Path = ?, Signature = ?, IndexedTo = ?, Bytes = ?, Lines = Lines + ?, IndexedAt = ? WHERE LogFile = ?",
            path, sig, int(indexed_to), int(size), int(added), now, key)
        entry.update({"added": int(added), "indexedTo": int(indexed_to), "pending": int(size - indexed_to)})
        report["files"].append(entry)
        report["lines"] += added
    report["stale"] = waiting or any(f.get("pending", 0) > 0 for f in report["files"])
    return json.dumps(report)
}

ClassMethod SimilarPython(pydir, catalog, file, path, offset, limit, topk, same, dims, maxtext) As %String [ Language = python ]
{
    import json
    import os
    import sys

    pydir = str(pydir)
    if pydir not in sys.path:
        sys.path.insert(0, pydir)
    import aperture_marks
    import aperture_sql as sql
    import aperture_vectors as av
    import iris

    fid, path = str(file), str(path)
    offset, limit, topk = int(offset), int(limit), int(topk)
    same, dims, maxtext = float(same), int(dims), int(maxtext)

    # The entry at the offset: its stamped line and the unstamped lines that continued it.
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as handle:
            handle.seek(offset)
            chunk = handle.read(8192)
    except OSError as e:
        return json.dumps({"error": "Cannot read %s: %s" % (fid, e), "status": 404})
    if offset < 0 or offset >= size:
        return json.dumps({"error": "No entry at offset %d of %s (the file is %d bytes)" % (offset, fid, size), "status": 404})
    raw_lines = chunk.split(b"\n")
    lines = [raw.decode("utf-8", errors="replace") for raw in raw_lines]
    lines = [line[:-1] if line.endswith("\r") else line for line in lines]
    parsed = av.parse_header(lines[0]) if lines else None
    if not parsed:
        return json.dumps({"error": "No stamped entry starts at offset %d of %s" % (offset, fid), "status": 404})
    text = lines[0]
    for line in lines[1:9]:
        if av.parse_header(line):
            break
        if line.strip():
            text += "\n" + line
    text = text[:maxtext]
    template = av.normalise(text)
    entry = {
        "file": fid,
        "offset": offset,
        "time": parsed["time"],
        "severity": parsed["severity"],
        "category": parsed["category"],
        "text": text,
        "template": template,
    }
    if not template:
        return json.dumps({"entry": entry, "matches": [], "summary": {"similar": 0, "of": 0, "first": "", "last": "", "threshold": same},
                           "method": "cosine similarity over hashed words (IRIS Vector Search, HNSW index)"})
    vector = av.literal(av.vectorise(text))
    # The file each key stands for today; an entry whose file is gone cannot be opened and is left out.
    files = [f for f in json.loads(str(catalog)) if f.get("kind") == "messages"]
    live, _ = aperture_marks.match(files, json.loads(iris.cls("Aperture.LogIndex").Marks()))
    names = {mark["key"]: name for name, mark in live.items()}
    # Until such entries are cleared they could take every place among the nearest, so the query itself
    # leaves them out, and compares every entry left rather than ask the vector index.
    counts = {row[0].upper(): int(row[1]) for row in sql.rows("SELECT LogFile, COUNT(*) FROM Aperture.LogLine GROUP BY LogFile")}
    keys = list(names) if aperture_marks.hidden(counts, live) else []
    query = ("SELECT TOP %d LogFile, ByteOffset, Stamp, Severity, Category, Entry, "
           "VECTOR_COSINE(Embedding, TO_VECTOR(?, DOUBLE, %d)) AS Score FROM %s Aperture.LogLine %s "
           "ORDER BY VECTOR_COSINE(Embedding, TO_VECTOR(?, DOUBLE, %d)) DESC" % (
               topk, dims, "%IGNOREINDEX Wording" if keys else "",
               "WHERE LogFile IN (%s)" % ", ".join("?" * len(keys)) if keys else "", dims))
    rows = []
    for row in sql.rows(query, vector, *keys, vector):
        if row[0] not in names:
            continue
        rows.append({
            "file": names[row[0]],
            "offset": int(row[1]),
            "time": row[2] or "",
            "severity": None if row[3] is None else int(row[3]),
            "category": row[4] or "",
            "text": row[5] or "",
            "score": round(float(row[6]), 4),
        })
    # Equal scores newest first: the index orders by similarity only.
    rows.sort(key=lambda r: r["time"], reverse=True)
    rows.sort(key=lambda r: r["score"], reverse=True)
    matches = [r for r in rows if not (r["file"] == fid and r["offset"] == offset)][:limit]
    alike = [r for r in rows if r["score"] >= same]
    times = sorted(r["time"] for r in alike if r["time"])
    seen_self = any(r["file"] == fid and r["offset"] == offset for r in rows)
    summary = {
        "similar": len(alike) + (0 if seen_self else 1),
        "of": len(rows),
        "first": min([times[0], entry["time"]]) if times else entry["time"],
        "last": max([times[-1], entry["time"]]) if times else entry["time"],
        "threshold": same,
        "capped": len(rows) >= topk and len(alike) >= topk,
    }
    return json.dumps({
        "entry": entry,
        "matches": matches,
        "summary": summary,
        "method": "cosine similarity over hashed words (IRIS Vector Search, HNSW index)",
    })
}

}

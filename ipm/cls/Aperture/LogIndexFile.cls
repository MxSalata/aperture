/// The watermark of one indexed log file: how far Aperture.LogIndex has read it, where the file is
/// now, and a signature of its first bytes, which finds it again after a rotation renamed it and
/// tells it from another file under the same name (ipm/python/lib/aperture_marks.py).
Class Aperture.LogIndexFile Extends %Persistent
{

/// The key its entries carry in Aperture.LogLine: unique for each file read, and the same after a
/// rotation. (Up to 1.7.3 it was the file's name; those rows stay as they are.)
Property LogFile As %String(MAXLEN = 128) [ Required ];

Index FileIdx On LogFile [ Unique ];

/// Where the file was when it was last read; its name today is the last part.
Property Path As %String(MAXLEN = 512);

/// SHA-256, hexadecimal, of the file's first 512 bytes.
Property Signature As %String(MAXLEN = 64);

/// Bytes indexed from the start of the file; the next refresh reads on from here.
Property IndexedTo As %Integer [ InitialExpression = 0 ];

/// The file's size when it was last read.
Property Bytes As %Integer [ InitialExpression = 0 ];

/// Entries indexed from this file.
Property Lines As %Integer [ InitialExpression = 0 ];

/// When the watermark last moved, YYYY-MM-DD HH:MM:SS on the instance's clock.
Property IndexedAt As %String(MAXLEN = 19);

}

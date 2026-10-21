"""Metadata-only WebDAV XML parser for the local indexing tool. No network or file reads."""
import sys
import json
import xml.etree.ElementTree as ET

raw = sys.stdin.buffer.read(6 * 1024 * 1024 + 1)
if len(raw) > 6 * 1024 * 1024 or b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():
    raise ValueError("Unsafe XML")
root = ET.fromstring(raw)
if root.tag != "{DAV:}multistatus":
    raise ValueError("Unexpected DAV root")
items = []
for response in root.findall("{DAV:}response"):
    props = []
    for status in response.findall("{DAV:}propstat"):
        if " 200 " in status.findtext("{DAV:}status", ""):
            prop = status.find("{DAV:}prop")
            if prop is not None:
                props.append(prop)
    if not props:
        continue
    def text(key):
        return next((p.findtext("{DAV:}" + key) for p in props if p.find("{DAV:}" + key) is not None), None)
    size = text("getcontentlength")
    items.append({
        "href": response.findtext("{DAV:}href", ""),
        "directory": any(p.find("{DAV:}resourcetype/{DAV:}collection") is not None for p in props),
        "bytes": int(size) if size and size.isdigit() else None,
        "modified": text("getlastmodified"),
        "mime": text("getcontenttype"),
        "etag": text("getetag"),
    })
sys.stdout.write(json.dumps(items, ensure_ascii=True))

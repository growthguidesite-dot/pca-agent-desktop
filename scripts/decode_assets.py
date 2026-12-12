#!/usr/bin/env python3
"""Restore binary/large assets from chunked text copies in the repo.

The repository is uploaded through a UTF-8-only, size-limited push, so
binary fonts/icons live as ``assets-base64/<path>.b64`` (split into
``.partNN`` chunks when large) and the big screenshot HTML lives as
``.partNN`` text chunks. Run once after checkout, before building
(CI does it for you):

    python scripts/decode_assets.py

Every restored file is verified against the SHA-256 in
assets-base64/manifest.json. Restored files are gitignored; the
chunked text copies are the source of truth in the repo.
"""
import base64
import hashlib
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def _read_parts(entry, key_single, key_parts):
    if key_parts in entry:
        return "".join((ROOT / p).read_text(encoding="utf-8") for p in entry[key_parts])
    return (ROOT / entry[key_single]).read_text(encoding="utf-8")


def main() -> int:
    manifest = json.loads((ROOT / "assets-base64" / "manifest.json").read_text(encoding="utf-8"))
    for entry in manifest["files"]:
        data = base64.b64decode(_read_parts(entry, "encoded", "encoded_parts"))
        if hashlib.sha256(data).hexdigest() != entry["sha256"] or len(data) != entry["bytes"]:
            print(f"CHECKSUM MISMATCH: {entry['path']}", file=sys.stderr)
            return 1
        target = ROOT / entry["path"]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        print(f"decoded {entry['path']} ({len(data)} bytes, sha256 ok)")
    for entry in manifest.get("text_files", []):
        text = _read_parts(entry, "path", "parts")
        data = text.encode("utf-8")
        if hashlib.sha256(data).hexdigest() != entry["sha256"] or len(data) != entry["bytes"]:
            print(f"CHECKSUM MISMATCH: {entry['path']}", file=sys.stderr)
            return 1
        target = ROOT / entry["path"]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        print(f"reassembled {entry['path']} ({len(data)} bytes, sha256 ok)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

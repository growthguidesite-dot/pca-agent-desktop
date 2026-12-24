#!/usr/bin/env python3
"""Update manifest banao: pc-agent-update.json

Istemaal:
  python3 make_manifest.py 0.6.0 https://github.com/.../PC.Agent_0.6.0_x64-setup.exe ./installer.exe "notes"

Ye file public releases repo ki release mein installer ke saath upload hoti hai.
App isi ko parh kar faisla karti hai ke naya version hai ya nahi.
SHA-256 lazmi hai: app hash na mile to download ki hui file phenk deti hai.
"""
import hashlib
import json
import sys


def sha256_of(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    if len(sys.argv) < 4:
        print(__doc__)
        return 2
    version, url, file_path = sys.argv[1], sys.argv[2], sys.argv[3]
    notes = sys.argv[4] if len(sys.argv) > 4 else ""
    if not url.startswith("https://github.com/"):
        print("URL sirf https://github.com/ se shuru hona chahiye")
        return 2
    manifest = {
        "version": version.lstrip("v"),
        "url": url,
        "sha256": sha256_of(file_path),
        "notes": notes,
    }
    with open("pc-agent-update.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

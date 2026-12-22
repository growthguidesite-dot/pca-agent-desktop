#!/usr/bin/env python3
"""Remote UI bundle banana, verify karna aur Worker par publish karna
(docs/REMOTE_UI.md dekho).

Signing key is script mein kabhi nahi aati aur print bhi nahi hoti:
publish ya to --sig-file (CI mein pehle se sign ki gayi .sig) leta hai,
ya env TAURI_SIGNING_PRIVATE_KEY maujood ho to `npx tauri signer sign`
chalata hai (key env se signer tak jati hai, command line par nahi).
Owner token env PC_AGENT_OWNER_TOKEN se aata hai, kabhi print nahi hota.

Usage:
  python scripts/ui_bundle.py build --version 1 --out dist-ui
  python scripts/ui_bundle.py verify dist-ui/manifest.json dist-ui/bundle.zip
  python scripts/ui_bundle.py publish --version 2 --sig-file dist-ui/manifest.json.sig
  python scripts/ui_bundle.py publish --version 3 --disabled --sig-file kill.sig
"""
import argparse
import base64
import hashlib
import io
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC = os.path.join(ROOT, "src")
# Fonts bundled rehte hain; indicator overlay kabhi remote nahi hota.
# Avatar ka JS/CSS remote ja sakta hai, lekin vendor libraries (three,
# three-vrm) aur model (dost.vrm) sirf installer mein hain: signed bundle
# bara na ho, aur purani app par module fail ho to fallback orb chalega.
# Nayi interface app.html hai; index.html purani UI backup/rollback
# ke tor par bundle mein rehti hai. Model/vendor installer mein hain.
UI_FILES = ["app.html", "app.css", "app.js", "index.html",
            "bridge.js", "live-call.js", "perf.js",
            "avatar-state.js", "avatar3d.js", "avatar-hologram.js",
            "avatar-holo3d.js", "avatar-lipsync.js", "avatar.css",
            "particle-human.js",
            "fonts.css"]
FORBIDDEN = {"indicator.html"}
DEFAULT_WORKER_URL = "https://pc-agent-office.pcagent-qudoos-4827.workers.dev"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def build_bundle(version: int, min_app: str, min_backend_api: int, out_dir: str,
                 disabled: bool = False) -> dict:
    if version < 1:
        raise ValueError("version 1 ya us se bara ho")
    files = {}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name in UI_FILES:
            if name in FORBIDDEN:
                raise ValueError(f"{name} remote bundle mein nahi ja sakta")
            with open(os.path.join(SRC, name), "rb") as f:
                data = f.read()
            files[name] = {"sha256": sha256(data), "size": len(data)}
            # Fixed timestamp: wohi input -> wohi bundle hash.
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, data)
    bundle = buf.getvalue()
    manifest = {
        "schema": 1,
        "ui_version": version,
        "min_app_version": min_app,
        "min_backend_api": min_backend_api,
        "disabled": bool(disabled),
        "bundle": {"file": "bundle.zip", "sha256": sha256(bundle), "size": len(bundle)},
        "files": files,
    }
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "bundle.zip"), "wb") as f:
        f.write(bundle)
    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, sort_keys=True)
    return manifest


def verify_bundle(manifest: dict, bundle: bytes) -> list:
    """Ghaltiyon ki fehrist; khaali fehrist = bundle theek hai."""
    errors = []
    if manifest.get("schema") != 1:
        errors.append("schema pehchana nahi gaya")
    if manifest.get("disabled"):
        errors.append("manifest disabled hai (kill switch)")
    meta = manifest.get("bundle") or {}
    if sha256(bundle) != meta.get("sha256"):
        errors.append("bundle hash match nahi hua")
        return errors  # andar ki files par bharosa nahi kar sakte
    try:
        z = zipfile.ZipFile(io.BytesIO(bundle))
    except zipfile.BadZipFile:
        return errors + ["bundle zip kharab hai"]
    names = set(z.namelist())
    expected = set((manifest.get("files") or {}).keys())
    if names & FORBIDDEN:
        errors.append("bundle mein mana file hai: " + ", ".join(sorted(names & FORBIDDEN)))
    if names != expected:
        errors.append(f"files match nahi: bundle={sorted(names)} manifest={sorted(expected)}")
    for name in sorted(names & expected):
        data = z.read(name)
        want = manifest["files"][name]
        if sha256(data) != want.get("sha256") or len(data) != want.get("size"):
            errors.append(f"{name} hash/size match nahi hua")
    return errors


def sign_manifest(manifest_path: str, sig_file: str = None, environ=None,
                  runner=subprocess.run) -> str:
    """Manifest ki minisign signature (text) lao.

    Pehle --sig-file (CI mein sign ki gayi), warna env
    TAURI_SIGNING_PRIVATE_KEY se `npx tauri signer sign`. Key sirf env
    mein rehti hai: na argv mein, na output mein. Signer ka output bhi
    print nahi karte, sirf .sig file parhte hain.
    """
    environ = os.environ if environ is None else environ
    if sig_file:
        with open(sig_file, encoding="utf-8") as f:
            signature = f.read().strip()
        if not signature:
            raise ValueError(f"sig file khaali hai: {sig_file}")
        return signature
    if not environ.get("TAURI_SIGNING_PRIVATE_KEY"):
        raise ValueError(
            "signature nahi mili: --sig-file do, ya env "
            "TAURI_SIGNING_PRIVATE_KEY set karo (CI secret se)")
    sig_path = manifest_path + ".sig"
    if os.path.exists(sig_path):
        os.remove(sig_path)  # purani signature ghalti se na uth jaye
    try:
        result = runner(
            ["npx", "tauri", "signer", "sign", manifest_path],
            cwd=ROOT, env=dict(environ), capture_output=True, text=True,
            timeout=120)
    except (OSError, subprocess.SubprocessError):
        raise ValueError("npx tauri signer nahi chala; --sig-file istemal karo")
    if result.returncode != 0 or not os.path.exists(sig_path):
        raise ValueError(
            "tauri signer sign fail hua; --sig-file se pehle se sign "
            "ki gayi signature do")
    with open(sig_path, encoding="utf-8") as f:
        signature = f.read().strip()
    if not signature:
        raise ValueError("signer ne khaali signature di")
    return signature


def publish_bundle(worker_url: str, token: str, manifest: dict,
                   manifest_text: str, signature: str, bundle: bytes,
                   opener=urllib.request.urlopen) -> dict:
    """Worker POST /ui/publish. Token sirf Authorization header mein
    jata hai, kabhi print/log nahi hota. manifest_text sign ki gayi
    file ke exact bytes hain, taake app signature verify kar sakay."""
    url = worker_url.rstrip("/") + "/ui/publish"
    if not (url.startswith("https://") or url.startswith("http://127.0.0.1")
            or url.startswith("http://localhost")):
        raise ValueError("worker URL https ho (owner token mehfooz rahe)")
    payload = json.dumps({
        "manifest": manifest,
        "manifest_text": manifest_text,
        "signature": signature,
        "bundle_base64": base64.b64encode(bundle).decode("ascii"),
    }).encode("utf-8")
    request = urllib.request.Request(url, data=payload, method="POST", headers={
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
        "User-Agent": "pc-agent-ui-bundle",
    })
    try:
        with opener(request, timeout=60) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        raise ValueError(f"Worker ne publish reject kiya ({e.code}): {detail}")


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("--version", type=int, required=True)
    b.add_argument("--min-app", default="0.2.3")
    b.add_argument("--min-backend-api", type=int, default=1)
    b.add_argument("--out", default=os.path.join(ROOT, "dist-ui"))
    v = sub.add_parser("verify")
    v.add_argument("manifest")
    v.add_argument("bundle")
    pub = sub.add_parser("publish")
    pub.add_argument("--version", type=int, required=True)
    pub.add_argument("--min-app", default="0.2.3")
    pub.add_argument("--min-backend-api", type=int, default=1)
    pub.add_argument("--out", default=os.path.join(ROOT, "dist-ui"))
    pub.add_argument("--worker-url",
                     default=os.environ.get("PC_AGENT_WORKER_URL", DEFAULT_WORKER_URL))
    pub.add_argument("--sig-file", default=None,
                     help="pehle se sign ki gayi manifest .sig file (CI)")
    pub.add_argument("--disabled", action="store_true",
                     help="kill switch: disabled manifest publish karo")
    pub.add_argument("--dry-run", action="store_true",
                     help="bundle+signature check karo, Worker par kuch na bhejo")
    args = p.parse_args(argv)
    if args.cmd == "build":
        m = build_bundle(args.version, args.min_app, args.min_backend_api, args.out)
        print(f"UI v{m['ui_version']} bundle tayyar: {args.out} "
              f"({m['bundle']['size']} bytes, sha256 {m['bundle']['sha256'][:12]}...)")
        print("Agla qadam: manifest.json par minisign signature (CI secret se), phir publish.")
        return 0
    if args.cmd == "publish":
        m = build_bundle(args.version, args.min_app, args.min_backend_api,
                         args.out, disabled=args.disabled)
        manifest_path = os.path.join(args.out, "manifest.json")
        with open(manifest_path, encoding="utf-8") as f:
            manifest_text = f.read()
        with open(os.path.join(args.out, "bundle.zip"), "rb") as f:
            bundle = f.read()
        # Kill switch par disabled wali ghalti mutawaqqa hai, baqi sab
        # hash/file ghaltiyan publish rok deti hain.
        errors = [e for e in verify_bundle(m, bundle) if "disabled" not in e]
        if errors:
            print("REJECT: " + "; ".join(errors), file=sys.stderr)
            return 1
        try:
            signature = sign_manifest(manifest_path, args.sig_file)
        except (OSError, ValueError) as e:
            print(f"Signature nahi mili: {e}", file=sys.stderr)
            return 2
        if args.dry_run:
            print(f"Dry run OK: UI v{m['ui_version']}"
                  f"{' (disabled/kill switch)' if args.disabled else ''} "
                  f"bundle {m['bundle']['size']} bytes, signature tayyar, "
                  f"Worker par kuch nahi bheja.")
            return 0
        token = os.environ.get("PC_AGENT_OWNER_TOKEN", "")
        if not token:
            print("Env PC_AGENT_OWNER_TOKEN set karo (owner token, "
                  "kabhi code/chat mein nahi).", file=sys.stderr)
            return 2
        try:
            result = publish_bundle(args.worker_url, token, m,
                                    manifest_text, signature, bundle)
        except (OSError, ValueError) as e:
            print(f"Publish fail: {e}", file=sys.stderr)
            return 1
        print(f"Publish ho gaya: UI v{result.get('ui_version')}"
              f"{' (disabled/kill switch)' if result.get('disabled') else ''}"
              f"{' (pehle se wohi tha)' if result.get('idempotent') else ''}.")
        return 0
    with open(args.manifest, encoding="utf-8") as f:
        manifest = json.load(f)
    with open(args.bundle, "rb") as f:
        bundle = f.read()
    errors = verify_bundle(manifest, bundle)
    if errors:
        print("REJECT: " + "; ".join(errors))
        return 1
    print(f"OK: UI v{manifest['ui_version']} bundle verify ho gaya.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

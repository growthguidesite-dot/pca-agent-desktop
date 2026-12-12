"""Build the backend sidecar and place it where Tauri externalBin expects:
src-tauri/binaries/pc-agent-backend-<target-triple>.exe
Run on Windows (CI does this); PyInstaller cannot cross-compile."""
import os
import platform
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def target_triple():
    if sys.platform.startswith("win"):
        return "x86_64-pc-windows-msvc"
    raise SystemExit("Sidecar must be built on Windows (PyInstaller does "
                     "not cross-compile). Use the GitHub Actions workflow.")


def main():
    subprocess.run([sys.executable, "-m", "PyInstaller", "--noconfirm",
                    "--clean", os.path.join(ROOT, "backend",
                                            "pc-agent-backend.spec")],
                   check=True, cwd=ROOT)
    built = os.path.join(ROOT, "dist", "pc-agent-backend.exe")
    if not os.path.isfile(built):
        raise SystemExit("PyInstaller output missing: " + built)
    dest_dir = os.path.join(ROOT, "src-tauri", "binaries")
    os.makedirs(dest_dir, exist_ok=True)
    dest = os.path.join(dest_dir,
                        "pc-agent-backend-%s.exe" % target_triple())
    shutil.copy2(built, dest)
    print("sidecar:", dest, os.path.getsize(dest), "bytes")


if __name__ == "__main__":
    main()

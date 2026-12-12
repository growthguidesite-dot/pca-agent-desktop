# PyInstaller onefile sidecar for the PC Agent backend.
# Build on Windows x64 ONLY (PyInstaller does not cross-compile):
#   pyinstaller --noconfirm --clean backend/pc-agent-backend.spec
# Output: dist/pc-agent-backend.exe  (Python + all deps bundled; the end
# user needs no Python/Node/Rust). Playwright's driver is bundled, but NO
# browser download: the agent drives installed Microsoft Edge
# (channel="msedge", present on Windows 10/11) with Chromium fallback.
import os
from PyInstaller.utils.hooks import collect_all, collect_dynamic_libs, collect_submodules

ROOT = os.path.abspath(os.path.join(SPECPATH, ".."))
datas, binaries, hiddenimports = [], [], []

def add(pkg):
    d, b, h = collect_all(pkg)
    datas.extend(d); binaries.extend(b); hiddenimports.extend(h)

for pkg in ("playwright", "pywinauto", "comtypes", "sounddevice",
            "soundfile", "qrcode", "PIL"):
    add(pkg)

binaries += collect_dynamic_libs("win32")
hiddenimports += collect_submodules("win32com")
hiddenimports += [
    "pc_agent", "hands", "features", "voice", "settings_store",
    "control_overlay", "vision",
    "psutil", "numpy", "pyautogui", "pyscreeze", "pymsgbox", "pytweening",
    "mouseinfo", "win32api", "win32con", "win32gui", "win32crypt",
    "win32cred", "win32com.client", "pythoncom", "pywintypes",
    "qrcode.image.svg", "qrcode.image.pil",
    "playwright.sync_api", "encodings.idna", "ssl", "ctypes.wintypes",
]

a = Analysis(
    [os.path.join(SPECPATH, "bridge.py")],
    pathex=[SPECPATH],
    binaries=binaries,
    datas=datas,
    hiddenimports=sorted(set(hiddenimports)),
    hookspath=[], runtime_hooks=[],
    excludes=["tkinter", "_tkinter", "matplotlib", "scipy", "pandas",
              "IPython", "jupyter", "pytest", "pip"],
    noarchive=False, optimize=1,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz, a.scripts, a.binaries, a.datas, [],
    name="pc-agent-backend",
    debug=False, bootloader_ignore_signals=False, strip=False,
    upx=False,  # UPX raises AV false positives on unsigned binaries
    console=True,  # REQUIRED for stdout ready-handshake; shell hides window
    icon=os.path.join(ROOT, "src-tauri", "icons", "icon.ico"),
)

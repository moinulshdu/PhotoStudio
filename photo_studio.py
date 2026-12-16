#!/usr/bin/env python3
"""Photo Studio desktop launcher.

Serves the Photo Studio web app on this computer only (127.0.0.1) and opens it
in its own window (Chrome or Edge app mode; default browser as a fallback).
Uses only Python's standard library — nothing to install.
"""
import json
import mimetypes
import os
import platform
import shutil
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

APP_NAME = "Photo Studio"
VERSION = "1.2.1"
HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "docs")

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/manifest+json", ".webmanifest")

last_ping = time.time()
browser_proc = None
browser_name = None


def data_dir():
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    elif sys.platform == "darwin":
        base = os.path.expanduser("~/Library/Application Support")
    else:
        base = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    d = os.path.join(base, "PhotoStudio")
    os.makedirs(d, exist_ok=True)
    return d


def find_browser():
    """Return (name, path) of an installed Chromium-based browser, or (None, None)."""
    cands = []
    if sys.platform == "win32":
        pf = [os.environ.get(k) for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
        for base in filter(None, pf):
            cands += [("Google Chrome", os.path.join(base, "Google", "Chrome", "Application", "chrome.exe")),
                      ("Microsoft Edge", os.path.join(base, "Microsoft", "Edge", "Application", "msedge.exe")),
                      ("Brave", os.path.join(base, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"))]
    elif sys.platform == "darwin":
        for root in ("/Applications", os.path.expanduser("~/Applications")):
            cands += [("Google Chrome", f"{root}/Google Chrome.app/Contents/MacOS/Google Chrome"),
                      ("Microsoft Edge", f"{root}/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
                      ("Brave", f"{root}/Brave Browser.app/Contents/MacOS/Brave Browser"),
                      ("Chromium", f"{root}/Chromium.app/Contents/MacOS/Chromium")]
    else:
        for exe, name in (("google-chrome", "Google Chrome"), ("google-chrome-stable", "Google Chrome"), ("chromium", "Chromium"),
                          ("chromium-browser", "Chromium"), ("microsoft-edge", "Microsoft Edge"), ("brave-browser", "Brave")):
            p = shutil.which(exe)
            if p:
                cands.append((name, p))
    for name, p in cands:
        if p and os.path.isfile(p):
            return name, p
    return None, None


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=WEB, **kw)

    def log_message(self, *a):
        pass

    def end_headers(self):
        # Cross-origin isolation enables RAW decoding (shared memory WebAssembly).
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        global last_ping
        if self.path.startswith("/api/env"):
            last_ping = time.time()
            return self._json(env_info())
        return super().do_GET()

    def do_POST(self):
        global last_ping
        if self.path.startswith("/api/ping"):
            last_ping = time.time()
            return self._json({"ok": True})
        if self.path.startswith("/api/bye"):
            last_ping = 0
            return self._json({"ok": True})
        if self.path.startswith("/api/shortcut"):
            try:
                return self._json({"ok": True, "path": create_shortcut()})
            except Exception as e:  # report to the app
                return self._json({"ok": False, "error": str(e)}, 500)
        self.send_error(404)


def env_info():
    pk = []
    for name in ("http.server", "json", "socket", "threading", "subprocess", "webbrowser"):
        try:
            __import__(name)
            pk.append({"name": name + " (standard library)", "ok": True})
        except Exception:
            pk.append({"name": name, "ok": False})
    return {
        "app": APP_NAME, "version": VERSION,
        "python": platform.python_version() + " (" + sys.executable + ")",
        "platform": f"{platform.system()} {platform.release()} ({platform.machine()})",
        "folder": HERE, "browser": browser_name, "packages": pk,
    }


def create_shortcut():
    desktop = os.path.join(os.path.expanduser("~"), "Desktop")
    if sys.platform == "win32":
        try:
            import ctypes.wintypes
            buf = ctypes.create_unicode_buffer(260)
            ctypes.windll.shell32.SHGetFolderPathW(None, 0x10, None, 0, buf)
            if buf.value:
                desktop = buf.value
        except Exception:
            pass
        lnk = os.path.join(desktop, "Photo Studio.lnk")
        pyw = shutil.which("pythonw") or sys.executable.replace("python.exe", "pythonw.exe")
        if not os.path.isfile(pyw):
            pyw = sys.executable
        ps = (
            "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('{lnk}');"
            "$s.TargetPath='{t}';$s.Arguments='\"{a}\"';$s.WorkingDirectory='{w}';"
            "$s.IconLocation='{i}';$s.Description='Photo Studio';$s.Save()"
        ).format(lnk=lnk.replace("'", "''"), t=pyw.replace("'", "''"), a=os.path.join(HERE, "photo_studio.py").replace("'", "''"),
                 w=HERE.replace("'", "''"), i=os.path.join(WEB, "icons", "icon.ico").replace("'", "''"))
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], check=True,
                       creationflags=0x08000000)
        return lnk
    if sys.platform == "darwin":
        app = os.path.join(desktop, "Photo Studio.app")
        macos = os.path.join(app, "Contents", "MacOS")
        res = os.path.join(app, "Contents", "Resources")
        os.makedirs(macos, exist_ok=True)
        os.makedirs(res, exist_ok=True)
        shutil.copy(os.path.join(WEB, "icons", "icon.icns"), os.path.join(res, "icon.icns"))
        script = os.path.join(macos, "PhotoStudio")
        py = sys.executable
        with open(script, "w") as f:
            f.write(f'#!/bin/bash\ncd "{HERE}"\nexec "{py}" "{os.path.join(HERE, "photo_studio.py")}"\n')
        os.chmod(script, 0o755)
        with open(os.path.join(app, "Contents", "Info.plist"), "w") as f:
            f.write("""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Photo Studio</string>
<key>CFBundleDisplayName</key><string>Photo Studio</string>
<key>CFBundleIdentifier</key><string>io.github.moinulshdu.photostudio</string>
<key>CFBundleVersion</key><string>""" + VERSION + """</string>
<key>CFBundleExecutable</key><string>PhotoStudio</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>""")
        return app
    path = os.path.join(desktop if os.path.isdir(desktop) else os.path.expanduser("~"), "photo-studio.desktop")
    with open(path, "w") as f:
        f.write(f"[Desktop Entry]\nType=Application\nName=Photo Studio\nComment=Photo editor\n"
                f"Exec={sys.executable} \"{os.path.join(HERE, 'photo_studio.py')}\"\nIcon={os.path.join(WEB, 'icons', 'icon-256.png')}\n"
                f"Terminal=false\nCategories=Graphics;Photography;\n")
    os.chmod(path, 0o755)
    apps = os.path.expanduser("~/.local/share/applications")
    try:
        os.makedirs(apps, exist_ok=True)
        shutil.copy(path, os.path.join(apps, "photo-studio.desktop"))
    except Exception:
        pass
    return path


def free_port(preferred=47615):
    for p in (preferred, preferred + 1, preferred + 2, 0):
        s = socket.socket()
        try:
            s.bind(("127.0.0.1", p))
            port = s.getsockname()[1]
            s.close()
            return port
        except OSError:
            s.close()
    return 0


def main():
    global browser_proc, browser_name
    if not os.path.isfile(os.path.join(WEB, "index.html")):
        print('The "docs" folder is missing. Keep photo_studio.py next to the docs folder.')
        input("Press Enter to close…")
        return
    port = free_port()
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{port}/index.html"
    name, exe = find_browser()
    if exe:
        browser_name = name
        profile = os.path.join(data_dir(), "window-profile")
        args = [exe, f"--app={url}", f"--user-data-dir={profile}", "--window-size=1440,900", "--no-first-run",
                "--no-default-browser-check", "--disable-features=Translate"]
        browser_proc = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print(f"{APP_NAME} is open in its own window ({name}). Close the window to quit.")
        browser_proc.wait()
        # some browsers hand off to an existing process; keep serving while the page pings
        while time.time() - last_ping < 15:
            time.sleep(2)
    else:
        browser_name = "default browser"
        webbrowser.open(url)
        print(f"{APP_NAME} opened in your browser at {url}")
        print("Keep this window open while you work. It closes by itself after you close the tab.")
        time.sleep(20)
        while time.time() - last_ping < 30:
            time.sleep(3)
    server.shutdown()


if __name__ == "__main__":
    main()

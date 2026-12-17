"""Build offline desktop archives on any host with Python 3.9+ (standard library)."""
import hashlib
import io
import json
from pathlib import Path
import plistlib
import shutil
import struct
import sys
import tarfile
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
DIST.mkdir(exist_ok=True)
PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
VERSION = "v26.13.1"
# nodejs.org/dist/v26.13.1/SHASUMS256.txt
HASHES = {
    "darwin-arm64": "aec2514ea1ceb2ba52455e9ec65986f6749a06dd759e5db2a72e6889668c9735",
    "darwin-x64": "82bb96078a24ca50b9c9a38f2379e6be6d87171fcd400fc14c8934b3bce96e2f",
    "linux-arm64": "80a330b35415382878df18d41afbd106ea89bfb3be0087d6608e289a14c5cc7d",
    "linux-x64": "518674de2b621728a5e4486f5fb3b7d2900bb3cc4aa97969edaa463db99f9778",
}


def runtime(target):
    base = f"node-{VERSION}-{target}"
    archive = DIST / (base + ".tar.gz")
    if not archive.exists():
        with urlopen(f"https://nodejs.org/dist/{VERSION}/{archive.name}", timeout=90) as response:
            with archive.open("wb") as out:
                shutil.copyfileobj(response, out)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != HASHES[target]:
        raise ValueError(f"Invalid Node download. Check {archive} before retrying.")
    with tarfile.open(archive) as bundle:
        return [bundle.extractfile(f"{base}/{file}").read() for file in ("bin/node", "LICENSE")]


def mac_icon():
    # Reuse the PNG renditions already in the Windows icon.
    ico = (ROOT / "desktop/Canvas.ico").read_bytes()
    chunks = []
    for index in range(int.from_bytes(ico[4:6], "little")):
        width, size, offset = struct.unpack_from("<B7xII", ico, 6 + index * 16)
        tag = {16: b"icp4", 32: b"icp5", 64: b"icp6", 128: b"ic07", 0: b"ic08"}.get(width)
        if tag:
            chunks.append(struct.pack(">4sI", tag, size + 8) + ico[offset:offset + size])
    return struct.pack(">4sI", b"icns", 8 + sum(map(len, chunks))) + b"".join(chunks)


def build(target):
    node, license_text = runtime(target)
    mac = target.startswith("darwin")
    root = "Open Canvas.app/Contents/" if mac else "Open Canvas/"
    app = "Resources/" if mac else "app/"
    binary = "MacOS/" if mac else ""
    entry = binary + ("OpenCanvas" if mac else "open-canvas")
    files = {app + name: (ROOT / name).read_bytes() for name in PACKAGE["files"] + ["package.json", "LICENSE"]}
    for name in ("portable.js", "session.js", "mac.js" if mac else "linux.py"):
        files[app + "desktop/" + name] = (ROOT / "desktop" / name).read_bytes()
    ico = (ROOT / "desktop/Canvas.ico").read_bytes()
    size, offset = struct.unpack_from("<II", ico, 14 + (int.from_bytes(ico[4:6], "little") - 1) * 16)
    files[app + "desktop/Canvas.png"] = ico[offset:offset + size]
    files[app + "NODE-LICENSE.txt"] = license_text
    files[binary + "node"] = node
    viewer = "../Resources" if mac else "app"
    files[entry] = f"""#!/bin/sh
set -eu
unset NODE_OPTIONS NODE_PATH
here=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
exec "$here/node" "$here/{viewer}/desktop/portable.js" "$@"
""".encode()
    if mac:
        files[app + "Canvas.icns"] = mac_icon()
        files["Info.plist"] = plistlib.dumps(dict(
            CFBundleName="Open Canvas", CFBundleIconFile="Canvas.icns", CFBundleExecutable="OpenCanvas", CFBundlePackageType="APPL",
            CFBundleIdentifier="com.omrlw.opencanvas", CFBundleVersion=PACKAGE["version"],
            CFBundleShortVersionString=PACKAGE["version"],
        ))
    name = "OpenCanvas-" + target.replace("darwin", "macos")
    path = DIST / (name + (".zip" if mac else ".tar.gz"))
    with (zipfile.ZipFile(path, "w") if mac else tarfile.open(path, "w:gz", compresslevel=6)) as bundle:
        for key, data in files.items():
            mode = 0o755 if key in (entry, binary + "node") else 0o644
            if mac:
                info = zipfile.ZipInfo(root + key)
                info.create_system = 3
                info.external_attr = (0o100000 | mode) << 16
                bundle.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
            else:
                info = tarfile.TarInfo(root + key)
                info.mode, info.size = mode, len(data)
                bundle.addfile(info, io.BytesIO(data))
    print(path)


if __name__ == "__main__":
    for platform in sys.argv[1:] or HASHES:
        build(platform)

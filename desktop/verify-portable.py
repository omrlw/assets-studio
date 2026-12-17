"""Check each offline archive on the build host, including its native CPU type."""
import json
import plistlib
from pathlib import Path
import struct
import tarfile
import zipfile

root = Path(__file__).resolve().parents[1]
package = json.loads((root / 'package.json').read_bytes())
for system in ('macos', 'linux'):
    mac = system == 'macos'
    for arch in ('arm64', 'x64'):
        ext = 'zip' if mac else 'tar.gz'
        path = root / 'dist' / f'OpenCanvas-{system}-{arch}.{ext}'
        base = 'Open Canvas.app/Contents/' if mac else 'Open Canvas/'
        binary = base + ('MacOS/' if mac else '')
        app = base + ('Resources/' if mac else 'app/')
        with (zipfile.ZipFile(path) if mac else tarfile.open(path)) as archive:
            def read(key):
                return archive.read(key) if mac else archive.extractfile(key).read()

            for key in ('node', 'OpenCanvas' if mac else 'open-canvas'):
                mode = archive.getinfo(binary + key).external_attr >> 16 if mac else archive.getmember(binary + key).mode
                assert mode & 0o111 == 0o111, key
            node = read(binary + 'node')
            if mac:
                assert node[:4] == bytes.fromhex('cffaedfe')
                assert struct.unpack_from('<I', node, 4)[0] == (0x100000c if arch == 'arm64' else 0x1000007)
                assert plistlib.loads(read(base + 'Info.plist'))['CFBundleVersion'] == package['version']
                assert read(app + 'Canvas.icns').startswith(b'icns')
            else:
                assert node[:4] == b'\x7fELF'
                assert struct.unpack_from('<H', node, 18)[0] == (183 if arch == 'arm64' else 62)
            assert read(app + 'desktop/Canvas.png').startswith(b'\x89PNG')
            for key in package['files'] + ['package.json', 'LICENSE', 'desktop/portable.js',
                                           'desktop/session.js', 'desktop/mac.js' if mac else 'desktop/linux.py']:
                assert read(app + key) == (root / key).read_bytes(), key
        print(path.name, package['version'], 'OK')

"""Verify and stage the isolated Windows video metadata helper. No global install."""
import hashlib
import shutil
import urllib.request
from pathlib import Path
from zipfile import ZipFile

CACHE = Path(".tools/video-dist")
OUT = Path(".tools/video-helper")
CACHE.mkdir(exist_ok=True, parents=True)
OUT.mkdir(exist_ok=True)


def dependency(url, digest):
    path = CACHE / url.rsplit("/", 1)[1]
    if not path.exists():
        with urllib.request.urlopen(url, timeout=60) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise RuntimeError("Unexpected dependency download")
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise RuntimeError("Invalid cached dependency: " + path.name)
    return path


python = dependency(
    "https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip",
    "52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964",
)
wheel = dependency(
    "https://files.pythonhosted.org/packages/c8/b0/648ddb4e9c0a03af66f85e363f8034def1ca281c48e73118238e00676299/yt_dlp-2026.12.12-py3-none-any.whl",
    "76b13e5485f34841bf10807be1103bb9d8e0551c0aef9aedbfd0e8eb69d9d974",
)
certs = dependency(
    "https://files.pythonhosted.org/packages/6d/39/5eec3296860b94ac20bb8ed807725b88f6adfab3f343df592afd975f5f86/certifi-2026.11.20-py3-none-any.whl",
    "7422df25243767b9877031a2248cb14d09ddac9beee846f4cef3d5c9191d488f",
)
with ZipFile(certs) as package:
    for name in package.namelist():
        if name.startswith("certifi/"):
            package.extract(name, OUT)
    notice = next(name for name in package.namelist() if name.endswith("/LICENSE"))
    (OUT / "certifi-LICENSE.txt").write_bytes(package.read(notice))
with ZipFile(python) as runtime:
    runtime.extractall(OUT)
with ZipFile(wheel) as package:
    license_name = next(p for p in package.namelist() if p.endswith("/licenses/LICENSE"))
    (OUT / "yt-dlp-LICENSE.txt").write_bytes(package.read(license_name))
shutil.copyfile(wheel, OUT / "yt-dlp.zip")
(OUT / "python314._pth").write_text("python314.zip\n.\nyt-dlp.zip\n", encoding="ascii")
shutil.copyfile("apps/native-host/video.py", OUT / "video.py")
shutil.copyfile("apps/native-host/discover.py", OUT / "discover.py")
shutil.copyfile("apps/native-host/streams.py", OUT / "streams.py")
# The independent FFmpeg executable is run only on local files.
import imageio_ffmpeg
ffmpeg = Path(imageio_ffmpeg.get_ffmpeg_exe())
with ffmpeg.open("rb") as stream:
    if hashlib.file_digest(stream, "sha256").hexdigest() != "3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec":
        raise RuntimeError("Expected the Windows x64 FFmpeg from imageio-ffmpeg 0.8.2")
shutil.copyfile(ffmpeg, OUT / "ffmpeg.exe")
shutil.copyfile("docs/FFmpeg-GPL-3.0.txt", OUT / "FFmpeg-GPL-3.0.txt")
shutil.copyfile("docs/ffmpeg-notice.txt", OUT / "ffmpeg-notice.txt")
print("Verified video helper", python.name, wheel.name, ffmpeg.name)

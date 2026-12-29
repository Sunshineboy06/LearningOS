"""Repack the checksum-pinned sherpa Piper model, without a second eSpeak dictionary."""
import hashlib
from pathlib import Path
import sys
import tarfile
import zipfile

archive = Path(sys.argv[1])
digest = "261b903a1fb2ce621e2b5b14233cd41223c3b9f9590f896c11daee4df22d9bd3"
if hashlib.sha256(archive.read_bytes()).hexdigest() != digest:
    raise SystemExit("Unexpected vits-piper-en_US-joe-medium.tar.bz2 digest")

output = Path(__file__).resolve().parent / "build" / "tts-joe.zip"
output.parent.mkdir(exist_ok=True)
required = {"tokens.txt", "en_US-joe-medium.onnx", "en_US-joe-medium.onnx.json", "MODEL_CARD"}
with tarfile.open(archive, "r|bz2") as source, zipfile.ZipFile(output, "w") as target:
    for member in source:
        name = member.name.removeprefix("vits-piper-en_US-joe-medium/")
        if member.isfile() and name in required:
            target.writestr(zipfile.ZipInfo(name), source.extractfile(member).read())
            required.remove(name)
if required:
    raise SystemExit(f"Missing files: {required}")
print(output, hashlib.sha256(output.read_bytes()).hexdigest())

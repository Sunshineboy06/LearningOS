import hashlib
import json
import os

import boto3
from botocore.config import Config

VERSION = "319.1.1"
account = os.environ["R2_ACCOUNT_ID"]
bucket = os.environ.get("R2_RELEASE_BUCKET") or "learningos-release"
assert bucket == "learningos-release", f"refusing bucket {bucket}"
endpoint = f"https://{account}.r2.cloudflarestorage.com"
client = boto3.client(
    "s3",
    endpoint_url=endpoint,
    aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
    aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
    region_name="auto",
    config=Config(signature_version="s3v4"),
)

base = "/tmp/lo-release-319.1.1"
uploads = [
    (f"releases/LearningOS-{VERSION}-x64-setup.exe", f"LearningOS-{VERSION}-x64-setup.exe",
     "application/vnd.microsoft.portable-executable", "public, max-age=31536000, immutable"),
    (f"releases/LearningOS-{VERSION}-x64-setup.exe.sig", f"LearningOS-{VERSION}-x64-setup.exe.sig",
     "application/octet-stream", "public, max-age=31536000, immutable"),
    ("latest.json", "latest.json", "application/json; charset=utf-8", "no-store"),
]
for key, name, ctype, cache in uploads:
    with open(os.path.join(base, name), "rb") as handle:
        data = handle.read()
    client.put_object(Bucket=bucket, Key=key, Body=data, ContentType=ctype, CacheControl=cache)
    print("uploaded", key, len(data), hashlib.sha256(data).hexdigest())

releases = [{
    "platform": "windows",
    "version": VERSION,
    "name": f"LearningOS-{VERSION}-x64-setup.exe",
    "key": f"releases/LearningOS-{VERSION}-x64-setup.exe",
}]
tmp = "/etc/learningos/releases.json.tmp"
with open(tmp, "w", encoding="utf-8") as handle:
    json.dump(releases, handle, ensure_ascii=False, indent=2)
    handle.write("\n")
os.chmod(tmp, 0o644)
os.replace(tmp, "/etc/learningos/releases.json")
print("updated /etc/learningos/releases.json")

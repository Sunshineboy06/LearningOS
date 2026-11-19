import os
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic
from uuid import uuid4

import boto3
from botocore.config import Config


BUCKET = "learningos-private"
DATABASE = "learningos_next"
DUMP_TIMEOUT = 900


class BackupError(RuntimeError):
    pass


def dump_database(destination, defaults_file):
    deadline = monotonic() + DUMP_TIMEOUT
    with destination.open("wb") as archive, subprocess.Popen(
        [
            "mysqldump", f"--defaults-extra-file={defaults_file}",
            "--single-transaction", "--quick", "--no-tablespaces",
            "--set-gtid-purged=OFF", DATABASE,
        ],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    ) as dump:
        try:
            with subprocess.Popen(
                ["gzip", "-c"], stdin=dump.stdout, stdout=archive, stderr=subprocess.DEVNULL,
            ) as gzip:
                dump.stdout.close()
                try:
                    gzip_status = gzip.wait(timeout=max(0, deadline - monotonic()))
                except BaseException:
                    gzip.kill()
                    raise
            dump_status = dump.wait(timeout=max(0, deadline - monotonic()))
            if dump_status != 0 or gzip_status != 0:
                raise BackupError(f"备份管道失败（mysqldump={dump_status}, gzip={gzip_status}）")
        finally:
            if dump.poll() is None:
                dump.kill()
    if destination.stat().st_size <= 20:
        raise BackupError("备份文件为空")


def main():
    timestamp = datetime.now(UTC)
    key = f"next/{timestamp:%Y-%m-%d}/learningos-next-{timestamp:%H%M%S}-{uuid4().hex[:8]}.sql.gz"
    try:
        with tempfile.TemporaryDirectory(prefix="learningos-next-backup-") as directory:
            archive = Path(directory) / "learningos-next.sql.gz"
            dump_database(archive, os.environ["MYSQL_DEFAULTS_FILE"])
            client = boto3.client(
                "s3", endpoint_url=os.environ["R2_ENDPOINT_URL"], region_name="auto",
                aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
                aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
                config=Config(connect_timeout=10, read_timeout=30, retries={"total_max_attempts": 3}),
            )
            client.upload_file(str(archive), BUCKET, key, ExtraArgs={"ContentType": "application/gzip"})
    except Exception as error:
        detail = str(error) if isinstance(error, BackupError) else type(error).__name__
        print(f"新版数据库备份失败（{detail}）", file=sys.stderr)
        return 1
    print(f"新版数据库备份完成，R2 对象为 {key}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

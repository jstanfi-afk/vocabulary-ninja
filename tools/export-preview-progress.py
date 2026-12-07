"""Export v1/v2 progress from an installed debug preview before uninstalling it."""
import argparse
import io
import json
import shlex
import subprocess
import tarfile
import tempfile
from pathlib import Path

import plyvel


PACKAGE = "com.realenglish.vocabularyninja"
LEVELDB_PATHS = (
    "app_webview/Default/Local Storage/leveldb",
    "app_webview/Local Storage/leveldb",
)
LEGACY_KEYS = {"vn2", "records"}


def decode(value):
    if value[:1] == b"\x01":
        return value[1:].decode("latin-1")
    if value[:1] == b"\x00":
        return value[1:].decode("utf-16-le")
    raise ValueError("Unsupported WebView storage encoding")


def export_progress(adb):
    subprocess.run([*adb, "shell", "am", "force-stop", PACKAGE], check=True)
    for database_path in LEVELDB_PATHS:
        command = f"run-as {PACKAGE} tar -cf - -C {shlex.quote(database_path)} ."
        copy = subprocess.run([*adb, "exec-out", command], capture_output=True)
        if copy.returncode == 0 and tarfile.is_tarfile(io.BytesIO(copy.stdout)):
            archive = copy.stdout
            break
    else:
        raise RuntimeError("Could not copy the preview WebView database")
    with tempfile.TemporaryDirectory() as directory:
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            for member in tar:
                if member.isfile() and Path(member.name).name not in ("LOCK", "LOG", "LOG.old"):
                    target = Path(directory) / Path(member.name).name
                    target.write_bytes(tar.extractfile(member).read())
        progress = {}
        with plyvel.DB(directory, create_if_missing=False) as database:
            for key, value in database.iterator(prefix=b"_file://"):
                _, sep, encoded_key = key.partition(b"\x00")
                if not sep:
                    continue
                name = decode(encoded_key)
                if name in LEGACY_KEYS:
                    progress[name] = json.loads(decode(value))
        return progress


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--serial", help="ADB device serial if multiple devices are connected")
    args = parser.parse_args()
    adb = ["adb", "-s", args.serial] if args.serial else ["adb"]
    progress = export_progress(adb)
    if not progress:
        parser.exit(1, "No preview progress found. Keep the preview installed.\n")
    with args.output.open("x", encoding="utf-8") as file:
        json.dump(progress, file, ensure_ascii=False)
    print(f"Saved {args.output}. Keep this backup before replacing the preview.")

"""Step 1: download the Open Images V7 box annotations and image info CSVs to D:\\bp-train\\oi-meta.

Resumable: files already complete are skipped. About 3.5 GB in total.
Run:  D:\\bp-train\\venv\\Scripts\\python.exe tools\\train\\01_get_annotations.py
"""

import sys
from pathlib import Path

import requests
from tqdm import tqdm

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import META  # noqa: E402

BASE = "https://storage.googleapis.com/openimages"
FILES = {
    "class-descriptions-boxable.csv": f"{BASE}/v7/oidv7-class-descriptions-boxable.csv",
    "train-annotations-bbox.csv": f"{BASE}/v6/oidv6-train-annotations-bbox.csv",
    "validation-annotations-bbox.csv": f"{BASE}/v5/validation-annotations-bbox.csv",
    "test-annotations-bbox.csv": f"{BASE}/v5/test-annotations-bbox.csv",
    # image info: original URL, author, licence (for attribution) and rotation
    "train-images.csv": f"{BASE}/2018_04/train/train-images-boxable-with-rotation.csv",
    "validation-images.csv": f"{BASE}/2018_04/validation/validation-images-with-rotation.csv",
    "test-images.csv": f"{BASE}/2018_04/test/test-images-with-rotation.csv",
}


def fetch(url: str, dest: Path) -> None:
    head = requests.head(url, timeout=60)
    head.raise_for_status()
    total = int(head.headers.get("content-length", 0))
    have = dest.stat().st_size if dest.exists() else 0
    if total and have == total:
        print(f"ok   {dest.name}")
        return
    hdrs = {"Range": f"bytes={have}-"} if have and total and have < total else {}
    mode = "ab" if hdrs else "wb"
    with requests.get(url, stream=True, timeout=60, headers=hdrs) as r:
        r.raise_for_status()
        with open(dest, mode) as f, tqdm(
            total=total, initial=have if hdrs else 0, unit="B", unit_scale=True, desc=dest.name
        ) as bar:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
                bar.update(len(chunk))


def main() -> None:
    META.mkdir(parents=True, exist_ok=True)
    for name, url in FILES.items():
        fetch(url, META / name)


if __name__ == "__main__":
    main()

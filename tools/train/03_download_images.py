"""Step 3: download the images in manifest.csv from the public Open Images mirror (CVDF, AWS S3)
and turn boxes.csv into COCO json files for YOLOX.

Images are shrunk so the long side is <= 640 px (saves disk and makes training faster) and
saved without EXIF. Resumable: images already on disk are skipped.
Run:  D:\\bp-train\\venv\\Scripts\\python.exe tools\\train\\03_download_images.py
"""

import io
import json
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import pandas as pd
import requests
from PIL import Image
from tqdm import tqdm

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import CLASSES, DATASET, IMAGES  # noqa: E402

MIRROR = "https://open-images-dataset.s3.amazonaws.com/{split}/{id}.jpg"
MAX_SIDE = 640
session = requests.Session()


def get(row) -> tuple[str, int, int] | None:
    dest = IMAGES / f"{row.ImageID}.jpg"
    if dest.exists():
        with Image.open(dest) as im:
            return row.ImageID, im.width, im.height
    for _ in range(3):
        try:
            r = session.get(MIRROR.format(split=row.oi_split, id=row.ImageID), timeout=30)
            if r.status_code != 200:
                return None
            im = Image.open(io.BytesIO(r.content)).convert("RGB")  # raw pixels, EXIF ignored
            s = MAX_SIDE / max(im.size)
            if s < 1:
                im = im.resize((round(im.width * s), round(im.height * s)), Image.BILINEAR)
            tmp = dest.with_suffix(".part")
            im.save(tmp, "JPEG", quality=90)
            tmp.replace(dest)
            return row.ImageID, im.width, im.height
        except Exception:  # noqa: BLE001 - retry network/decode errors
            continue
    return None


def to_coco(imgs: pd.DataFrame, boxes: pd.DataFrame, sizes: dict) -> dict:
    images, anns = [], []
    by_img = boxes.groupby("ImageID")
    for i, iid in enumerate(imgs.ImageID, start=1):
        if iid not in sizes:
            continue
        w, h = sizes[iid]
        images.append({"id": i, "file_name": f"{iid}.jpg", "width": w, "height": h})
        if iid not in by_img.groups:
            continue
        for b in by_img.get_group(iid).itertuples():
            x0, x1, y0, y1 = b.XMin * w, b.XMax * w, b.YMin * h, b.YMax * h
            bw, bh = x1 - x0, y1 - y0
            if bw < 2 or bh < 2:
                continue
            anns.append({
                "id": len(anns) + 1, "image_id": i, "category_id": CLASSES.index(b.cls) + 1,
                "bbox": [round(x0, 2), round(y0, 2), round(bw, 2), round(bh, 2)],
                "area": round(bw * bh, 2), "iscrowd": 0,
            })
    cats = [{"id": k + 1, "name": c} for k, c in enumerate(CLASSES)]
    return {"images": images, "annotations": anns, "categories": cats}


def main() -> None:
    IMAGES.mkdir(parents=True, exist_ok=True)
    imgs = pd.read_csv(DATASET / "manifest.csv")
    boxes = pd.read_csv(DATASET / "boxes.csv")
    sizes, failed = {}, []
    with ThreadPoolExecutor(32) as ex:
        futs = {ex.submit(get, r): r.ImageID for r in imgs.itertuples()}
        for f in tqdm(as_completed(futs), total=len(futs), desc="images", mininterval=10):
            res = f.result()
            if res:
                sizes[res[0]] = (res[1], res[2])
            else:
                failed.append(futs[f])
    print(f"downloaded {len(sizes)}, failed {len(failed)}")
    imgs["downloaded"] = imgs.ImageID.isin(sizes)
    imgs.to_csv(DATASET / "manifest.csv", index=False)
    ann_dir = IMAGES.parent / "annotations"  # where YOLOX's COCODataset looks
    ann_dir.mkdir(exist_ok=True)
    for split in ("train", "test"):
        coco = to_coco(imgs[imgs.split == split], boxes, sizes)
        (ann_dir / f"{split}.json").write_text(json.dumps(coco))
        print(split, len(coco["images"]), "images", len(coco["annotations"]), "boxes")


if __name__ == "__main__":
    main()

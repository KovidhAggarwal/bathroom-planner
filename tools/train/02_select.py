"""Step 2: pick the images from Open Images and write the dataset manifest.

- Keeps boxes for our 11 classes only (see common.CLASS_MAP); drops drawings (IsDepiction=1).
- "bathroom" images: have at least one bathroom anchor box (WC, bathtub, shower, sink, tap,
  towel, bathroom cabinet, plumbing fixture...). All our classes are taken from them.
- "indoor" extra images: for classes that are rare in bathroom images (light, mirror, door,
  window, shower) we add capped numbers of other indoor photos (see common.EXTRA_CLASSES).
- Drops images that Open Images says need rotating (keeps the box maths simple).
- Open Images "train" -> our train; Open Images "validation" + "test" -> our held-out test set.

Writes D:\\bp-train\\dataset\\manifest.csv (one row per image, with author/licence/URL for
attribution), boxes.csv (one row per box, normalised 0..1), class_counts.csv and classes.txt.
Run:  D:\\bp-train\\venv\\Scripts\\python.exe -I tools\\train\\02_select.py
"""

import argparse
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    BATHROOM_ANCHORS, CLASS_MAP, CLASSES, DATASET, EXTRA_CLASSES, EXTRA_TEST_CAP, INDOOR_CONTEXT,
    META, TRAIN_DIR,
)

BOX_COLS = ["ImageID", "LabelName", "XMin", "XMax", "YMin", "YMax", "IsGroupOf", "IsDepiction"]
SPLITS = {"train": "train", "validation": "test", "test": "test"}  # OI split -> our split


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()

    desc = pd.read_csv(META / "class-descriptions-boxable.csv", header=None, names=["mid", "name"])
    name2mid = dict(zip(desc.name, desc.mid))
    mid = lambda n: name2mid[n]  # noqa: E731  (KeyError = name typo)
    mid2cls = {mid(n): cls for cls, names in CLASS_MAP.items() for n in names}
    anchor_mids = {mid(n) for n in BATHROOM_ANCHORS}
    context_mids = {mid(n) for n in INDOOR_CONTEXT}
    wanted = set(mid2cls) | anchor_mids | context_mids

    all_boxes, all_imgs = [], []
    for oi_split, our_split in SPLITS.items():
        parts = [c[c.LabelName.isin(wanted)] for c in pd.read_csv(
            META / f"{oi_split}-annotations-bbox.csv", usecols=BOX_COLS, chunksize=2_000_000)]
        b = pd.concat(parts)
        b = b[b.IsDepiction != 1]
        info = pd.read_csv(META / f"{oi_split}-images.csv")
        if "Rotation" in info:
            info = info[info.Rotation.fillna(0) == 0]
        ok_ids = set(info.ImageID)
        b = b[b.ImageID.isin(ok_ids)]

        bath = set(b.loc[b.LabelName.isin(anchor_mids), "ImageID"])
        indoor = set(b.loc[b.LabelName.isin(context_mids), "ImageID"]) - bath
        ours = b[b.LabelName.isin(mid2cls)].copy()
        ours["cls"] = ours.LabelName.map(mid2cls)
        ours["area"] = (ours.XMax - ours.XMin) * (ours.YMax - ours.YMin)

        extra: set = set()
        for cls, cap in EXTRA_CLASSES.items():
            cap = cap if our_split == "train" else EXTRA_TEST_CAP // 2  # 2 OI splits -> test
            cand = ours[(ours.cls == cls) & (ours.area >= 0.01) & ours.ImageID.isin(indoor)]
            ids = pd.Series(sorted(set(cand.ImageID) - extra)).sample(frac=1, random_state=args.seed)
            extra |= set(ids.head(cap))
        keep = bath | extra
        ours = ours[ours.ImageID.isin(keep)]
        info = info[info.ImageID.isin(keep)].copy()
        info["scene"] = info.ImageID.map(lambda i: "bathroom" if i in bath else "indoor")
        info = info.assign(oi_split=oi_split, split=our_split)
        all_boxes.append(ours)
        all_imgs.append(info)
        print(f"{oi_split}: {len(bath)} bathroom + {len(extra)} indoor images, {len(ours)} boxes")

    boxes = pd.concat(all_boxes)
    imgs = pd.concat(all_imgs).drop_duplicates("ImageID")

    DATASET.mkdir(parents=True, exist_ok=True)
    keep_cols = ["ImageID", "split", "scene", "oi_split", "OriginalURL", "OriginalLandingURL",
                 "License", "AuthorProfileURL", "Author", "Title"]
    imgs[[c for c in keep_cols if c in imgs.columns]].to_csv(DATASET / "manifest.csv", index=False)
    boxes[["ImageID", "cls", "XMin", "XMax", "YMin", "YMax", "IsGroupOf"]].to_csv(
        DATASET / "boxes.csv", index=False)
    for d in (DATASET, TRAIN_DIR):
        (d / "classes.txt").write_text("\n".join(CLASSES) + "\n")

    tab = boxes.merge(imgs[["ImageID", "split"]], on="ImageID")
    summary = tab.pivot_table(index="cls", columns="split", values="ImageID", aggfunc="count")
    summary = summary.reindex(CLASSES).fillna(0).astype(int)
    print("\nboxes per class:\n", summary)
    print("\nimages:", imgs.groupby(["split", "scene"]).size().to_dict())
    print("licences:", imgs.License.value_counts().to_dict())
    summary.to_csv(DATASET / "class_counts.csv")


if __name__ == "__main__":
    main()

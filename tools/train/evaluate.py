"""Score a trained checkpoint on the held-out test split: mAP@0.5 (COCO style) and, per class,
precision and recall at a working confidence (default 0.3, IoU >= 0.5).

Run:  D:\\bp-train\\venv\\Scripts\\python.exe tools\\train\\evaluate.py --ckpt D:\\bp-train\\runs\\bp_nano_416\\best.pth
Writes <ckpt folder>\\eval.json. Also imported by train.py for quick checks during training.
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bp_exp import BPExp  # noqa: E402
from common import CLASSES  # noqa: E402
from yolox.utils import postprocess  # noqa: E402


def box_iou(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """a: (n,4) b: (m,4) in x1y1x2y2 -> (n,m)"""
    lt = np.maximum(a[:, None, :2], b[None, :, :2])
    rb = np.minimum(a[:, None, 2:], b[None, :, 2:])
    inter = np.clip(rb - lt, 0, None).prod(2)
    area = lambda x: (x[:, 2] - x[:, 0]) * (x[:, 3] - x[:, 1])  # noqa: E731
    return inter / (area(a)[:, None] + area(b)[None, :] - inter + 1e-9)


@torch.no_grad()
def run_on_dataset(model, exp, max_images=None, batch=8):
    ds = exp.get_eval_dataset()
    n = len(ds) if max_images is None else min(max_images, len(ds))
    model.eval()
    dets = []  # coco result dicts
    for s in range(0, n, batch):
        items = [ds[i] for i in range(s, min(n, s + batch))]
        x = torch.from_numpy(np.stack([it[0] for it in items])).float()
        out = postprocess(model(x), exp.num_classes, exp.test_conf, exp.nmsthre)
        for it, o in zip(items, out):
            img_id = int(it[3]) if np.ndim(it[3]) == 0 else int(np.asarray(it[3]).ravel()[0])
            h, w = it[2]
            r = min(exp.test_size[0] / h, exp.test_size[1] / w)
            if o is None:
                continue
            o = o.numpy()
            for x1, y1, x2, y2, obj, cc, c in o:
                x1, y1, x2, y2 = x1 / r, y1 / r, x2 / r, y2 / r
                dets.append({"image_id": img_id, "category_id": int(c) + 1,
                             "bbox": [float(x1), float(y1), float(x2 - x1), float(y2 - y1)],
                             "score": float(obj * cc)})
    ids = [int(ds.ids[i]) for i in range(n)]
    return ds.coco, ids, dets


def score(coco, ids, dets, conf=0.3, iou_thr=0.5) -> dict:
    from pycocotools.cocoeval import COCOeval

    res = {"images": len(ids), "conf": conf, "per_class": {}}
    if dets:
        cdt = coco.loadRes(dets)
        ev = COCOeval(coco, cdt, "bbox")
        ev.params.imgIds = ids
        ev.evaluate()
        ev.accumulate()
        ev.summarize()
        res["mAP50_95"], res["mAP50"] = float(ev.stats[0]), float(ev.stats[1])
        prec = ev.eval["precision"]  # [iou, recall, class, area, maxdet]
    else:
        res["mAP50_95"] = res["mAP50"] = 0.0
        prec = None

    by_img: dict = {}
    for d in dets:
        by_img.setdefault((d["image_id"], d["category_id"]), []).append(d)
    for k, name in enumerate(CLASSES):
        cid = k + 1
        tp = fp = n_gt = 0
        for iid in ids:
            g = [a["bbox"] for a in coco.imgToAnns[iid] if a["category_id"] == cid]
            p = [d for d in by_img.get((iid, cid), []) if d["score"] >= conf]
            n_gt += len(g)
            if not p:
                continue
            p.sort(key=lambda d: -d["score"])
            pb = np.array([[*d["bbox"][:2], d["bbox"][0] + d["bbox"][2], d["bbox"][1] + d["bbox"][3]]
                           for d in p])
            if not g:
                fp += len(p)
                continue
            gb = np.array([[x, y, x + w, y + h] for x, y, w, h in g])
            iou = box_iou(pb, gb)
            used = set()
            for i in range(len(p)):  # greedy: highest score first takes the best free match
                cands = [j for j in np.argsort(-iou[i]) if j not in used and iou[i, j] >= iou_thr]
                if cands:
                    used.add(cands[0])
                    tp += 1
                else:
                    fp += 1
        ap50 = None
        if prec is not None:
            pr = prec[0, :, k, 0, 2]
            ap50 = float(pr[pr > -1].mean()) if (pr > -1).any() else None
        res["per_class"][name] = {
            "gt": n_gt, "tp": tp, "fp": fp,
            "recall": tp / n_gt if n_gt else None,
            "precision": tp / (tp + fp) if (tp + fp) else None,
            "AP50": ap50,
        }
    return res


def load_model(ckpt_path: str, use_ema: bool = True):
    ck = torch.load(ckpt_path, map_location="cpu", weights_only=False)
    exp = BPExp(model=ck["model_name"], size=ck["size"], max_epoch=ck.get("max_epoch", 40))
    model = exp.get_model()
    model.load_state_dict(ck["ema"] if use_ema and "ema" in ck else ck["model"])
    model.eval()
    return model, exp, ck


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--conf", type=float, default=0.3)
    ap.add_argument("--max-images", type=int, default=None)
    ap.add_argument("--threads", type=int, default=8)
    args = ap.parse_args()
    torch.set_num_threads(args.threads)
    model, exp, ck = load_model(args.ckpt)
    coco, ids, dets = run_on_dataset(model, exp, args.max_images)
    res = score(coco, ids, dets, conf=args.conf)
    res["ckpt"] = str(args.ckpt)
    res["epoch"] = ck.get("epoch")
    print(json.dumps(res, indent=1))
    Path(args.ckpt).with_name("eval.json").write_text(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()

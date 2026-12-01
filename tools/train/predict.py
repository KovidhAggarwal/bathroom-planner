"""Run the exported ONNX detector on photos and save copies with boxes drawn.

This is also the reference for the app integration: same preprocessing, decoding and NMS.
Run:  D:\\bp-train\\venv\\Scripts\\python.exe tools\\train\\predict.py --onnx data\\detector\\bathroom-detector-v1.onnx --out tools\\train\\examples <photos...>
"""

import argparse
import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import CLASSES  # noqa: E402

COLOURS = [(0, 0, 255), (255, 128, 0), (255, 0, 255), (0, 200, 255), (200, 200, 0), (0, 255, 0),
           (128, 0, 255), (0, 128, 255), (255, 0, 128), (0, 255, 255), (128, 128, 255)]


def letterbox(img: np.ndarray, size: int) -> tuple[np.ndarray, float]:
    r = min(size / img.shape[0], size / img.shape[1])
    resized = cv2.resize(img, (int(img.shape[1] * r), int(img.shape[0] * r)),
                         interpolation=cv2.INTER_LINEAR)
    pad = np.full((size, size, 3), 114, dtype=np.uint8)
    pad[: resized.shape[0], : resized.shape[1]] = resized
    return pad.transpose(2, 0, 1)[None].astype(np.float32), r


def nms(boxes: np.ndarray, scores: np.ndarray, thr: float) -> list[int]:
    order, keep = scores.argsort()[::-1], []
    while order.size:
        i = order[0]
        keep.append(int(i))
        xx1 = np.maximum(boxes[i, 0], boxes[order[1:], 0])
        yy1 = np.maximum(boxes[i, 1], boxes[order[1:], 1])
        xx2 = np.minimum(boxes[i, 2], boxes[order[1:], 2])
        yy2 = np.minimum(boxes[i, 3], boxes[order[1:], 3])
        inter = np.clip(xx2 - xx1, 0, None) * np.clip(yy2 - yy1, 0, None)
        a = lambda j: (boxes[j, 2] - boxes[j, 0]) * (boxes[j, 3] - boxes[j, 1])  # noqa: E731
        iou = inter / (a(i) + a(order[1:]) - inter + 1e-9)
        order = order[1:][iou <= thr]
    return keep


def detect(sess, img_bgr: np.ndarray, conf=0.3, nms_thr=0.45) -> list[dict]:
    size = sess.get_inputs()[0].shape[2]
    x, r = letterbox(img_bgr, size)
    out = sess.run(None, {sess.get_inputs()[0].name: x})[0][0]  # (N, 5 + C)
    cls = out[:, 5:].argmax(1)
    score = out[:, 4] * out[np.arange(len(out)), 5 + cls]
    m = score >= conf
    b, s, c = out[m, :4], score[m], cls[m]
    xyxy = np.stack([b[:, 0] - b[:, 2] / 2, b[:, 1] - b[:, 3] / 2,
                     b[:, 0] + b[:, 2] / 2, b[:, 1] + b[:, 3] / 2], 1) / r
    res = []
    for k in np.unique(c):  # per-class NMS
        idx = np.where(c == k)[0]
        for j in nms(xyxy[idx], s[idx], nms_thr):
            i = idx[j]
            res.append({"label": CLASSES[int(k)], "score": round(float(s[i]), 3),
                        "box": [round(float(v), 1) for v in xyxy[i]]})
    return sorted(res, key=lambda d: -d["score"])


def draw(img: np.ndarray, dets: list[dict]) -> np.ndarray:
    img = img.copy()
    t = max(2, round(max(img.shape[:2]) / 400))
    for d in dets:
        x1, y1, x2, y2 = map(int, d["box"])
        col = COLOURS[CLASSES.index(d["label"]) % len(COLOURS)]
        cv2.rectangle(img, (x1, y1), (x2, y2), col, t)
        txt = f"{d['label']} {d['score']:.2f}"
        fs = t * 0.4
        (tw, th), _ = cv2.getTextSize(txt, cv2.FONT_HERSHEY_SIMPLEX, fs, t)
        y = max(th + 4, y1)
        cv2.rectangle(img, (x1, y - th - 6), (x1 + tw + 4, y), col, -1)
        cv2.putText(img, txt, (x1 + 2, y - 4), cv2.FONT_HERSHEY_SIMPLEX, fs, (255, 255, 255), t)
    return img


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--onnx", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--conf", type=float, default=0.3)
    ap.add_argument("photos", nargs="+")
    args = ap.parse_args()
    so = ort.SessionOptions()
    sess = ort.InferenceSession(args.onnx, so, providers=["CPUExecutionProvider"])
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    report = {}
    for p in args.photos:
        img = cv2.imread(p)  # applies EXIF rotation, like a browser does
        t0 = time.time()
        dets = detect(sess, img, args.conf)
        ms = (time.time() - t0) * 1000
        cv2.imwrite(str(out / (Path(p).stem + "-boxes.jpg")), draw(img, dets),
                    [cv2.IMWRITE_JPEG_QUALITY, 88])
        report[Path(p).name] = {"ms": round(ms), "detections": dets}
        print(Path(p).name, f"{ms:.0f} ms:", ", ".join(f"{d['label']} {d['score']:.2f}" for d in dets))
    (out / "detections.json").write_text(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()

"""Export a trained checkpoint to ONNX and check it against PyTorch with onnxruntime (CPU).

Output file: data\\detector\\bathroom-detector-v<N>.onnx (+ .json with classes, size, sha256).
The graph includes YOLOX's box decoding but NOT NMS (do NMS in the app, see predict.py).

Run:  D:\\bp-train\\venv\\Scripts\\python.exe tools\\train\\export_onnx.py --ckpt D:\\bp-train\\runs\\bp_nano_416\\best.pth --version 1
"""

import argparse
import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import CLASSES, DETECTOR_OUT  # noqa: E402
from evaluate import load_model  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--version", type=int, default=1)
    ap.add_argument("--opset", type=int, default=17)
    args = ap.parse_args()

    model, exp, ck = load_model(args.ckpt)
    model.head.decode_in_inference = True
    size = exp.test_size[0]
    DETECTOR_OUT.mkdir(parents=True, exist_ok=True)
    name = f"bathroom-detector-v{args.version}"
    onnx_path = DETECTOR_OUT / f"{name}.onnx"

    dummy = torch.zeros(1, 3, size, size)
    torch.onnx.export(model, dummy, str(onnx_path), input_names=["images"], output_names=["output"],
                      opset_version=args.opset, dynamo=False)
    import onnx

    m = onnx.load(str(onnx_path))
    onnx.checker.check_model(m)
    try:
        from onnxsim import simplify

        m2, ok = simplify(m)
        if ok:
            onnx.save(m2, str(onnx_path))
    except Exception as e:  # noqa: BLE001 - simplifier is optional
        print("onnxsim skipped:", e)

    import onnxruntime as ort

    so = ort.SessionOptions()
    sess = ort.InferenceSession(str(onnx_path), so, providers=["CPUExecutionProvider"])
    rng = np.random.default_rng(0)
    x = rng.uniform(0, 255, (1, 3, size, size)).astype(np.float32)
    with torch.no_grad():
        ref = model(torch.from_numpy(x)).numpy()
    got = sess.run(None, {"images": x})[0]
    diff = float(np.abs(ref - got).max())
    sess.run(None, {"images": x})
    t0 = time.time()
    for _ in range(20):
        sess.run(None, {"images": x})
    ms = (time.time() - t0) / 20 * 1000

    sha = hashlib.sha256(onnx_path.read_bytes()).hexdigest()
    meta = {
        "name": name, "version": args.version, "architecture": f"YOLOX-{exp.model_name}",
        "classes": CLASSES, "input": {"name": "images", "shape": [1, 3, size, size],
                                      "format": "BGR, 0..255 float, NCHW, letterbox top-left, pad 114"},
        "output": {"name": "output", "shape": list(got.shape),
                   "layout": "cx, cy, w, h (input pixels), objectness, then one score per class; "
                             "final score = objectness * class score; NMS not included"},
        "trained_epochs": ck.get("epoch"), "sha256": sha, "bytes": onnx_path.stat().st_size,
        "max_abs_diff_vs_pytorch": diff, "onnxruntime_ms_per_image_cpu": round(ms, 1),
        "licence": "Apache-2.0 (YOLOX code/weights); trained on Open Images V7 (CC BY 4.0 / CC BY 2.0)",
    }
    (DETECTOR_OUT / f"{name}.json").write_text(json.dumps(meta, indent=1))
    print(json.dumps(meta, indent=1))


if __name__ == "__main__":
    main()

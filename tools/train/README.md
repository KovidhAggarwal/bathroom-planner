# Bathroom photo detector: training

Our own offline object detector for customer bathroom photos (step C of `docs/photo-detect-plan.md`).
It is trained once on a PC and shipped as a small ONNX file; other laptops only run it (onnxruntime).

## Current model

|              |                                                                                                                                                     |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| File         | `data/detector/bathroom-detector-v1.onnx` (gitignored; meta in `bathroom-detector-v1.json` next to it)                                              |
| Version      | **1** (1 Dec 2026)                                                                                                                                  |
| SHA-256      | `97c7fa8a8c4d0525d2ea54bb1a351a5f94b0f9a78ff2ed7669d2d12df71bcbc9`                                                                                  |
| Size         | 3,729,759 bytes                                                                                                                                     |
| Architecture | YOLOX-Nano (depth 0.33, width 0.25, depthwise), from COCO-pretrained `yolox_nano.pth`                                                               |
| Input size   | 416 × 416                                                                                                                                           |
| Classes (11) | wc, basin, bathtub, shower, mirror, window, door, tap, towel, light, cabinet                                                                        |
| Training     | Open Images V7 subset: 5,725 train images, 12,394 boxes; 25 epochs (best of 35), CPU                                                                |
| Score        | mAP@0.5 **0.435** on 620 held-out photos                                                                                                            |
| Speed        | about 185 ms per photo on an i5-13420H (onnxruntime CPU)                                                                                            |
| Licence      | Apache-2.0 (YOLOX code and weights). Training data: Open Images (CC BY 4.0 annotations, CC BY 2.0 images), attribution in `THIRD-PARTY-LICENSES.md` |

The ONNX file is not in Git. To get it on another PC, copy `data/detector/` across, or retrain
(below), then check the SHA-256 matches.

Scores per class: [RESULTS.md](RESULTS.md). Example photos with boxes: `data/detector/examples/`
(not in Git, because they are real photos).

## How the app must run it (contract)

- **Input** `images`: float32 `[1, 3, S, S]` (S = input size above), **BGR** channel order, raw
  0..255 values (no mean/std). Letterbox: `r = min(S/h, S/w)`, resize the photo by `r`, paste it at
  the **top-left** of an S×S canvas filled with 114.
- **Output** `output`: float32 `[1, N, 5 + 11]`; per row `cx, cy, w, h` (pixels of the S×S input),
  `objectness`, then one score per class (already sigmoided). Score = objectness × best class score.
  Divide boxes by `r` to get photo pixels.
- **No NMS inside the model.** Do per-class NMS (IoU 0.45) and keep score ≥ 0.3.
- Class order = `classes.txt`: wc, basin, bathtub, shower, mirror, window, door, tap, towel, light, cabinet.
- Reference code for all of the above: `predict.py` (`letterbox`, `detect`, `nms`).

## Retrain from scratch

Everything big lives on **D:\bp-train** (set `BP_TRAIN_ROOT` to change). CPU only is fine.

```powershell
# 1. Python env (once): use any Python 3.12
python -m venv D:\bp-train\venv
D:\bp-train\venv\Scripts\python.exe -m pip install torch==2.15.0 torchvision==0.29.2 --index-url https://download.pytorch.org/whl/cpu
D:\bp-train\venv\Scripts\python.exe -m pip install -r tools\train\requirements.txt

# 2. YOLOX code (Apache-2.0) and its COCO weights (once)
git clone https://github.com/Megvii-BaseDetection/YOLOX.git D:\bp-train\YOLOX   # we used commit 6ddff48
curl.exe -L -o D:\bp-train\weights\yolox_nano.pth https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.pth

# 3. Data: Open Images V7 annotations (~3 GB), pick images, download them (~6,300 images, ~0.6 GB)
D:\bp-train\venv\Scripts\python.exe -I tools\train\01_get_annotations.py
D:\bp-train\venv\Scripts\python.exe -I tools\train\02_select.py
D:\bp-train\venv\Scripts\python.exe -I tools\train\03_download_images.py

# 4. Time it, then train. It resumes from last.pth. Start it in its own window (D:\bp-train\run_train.bat
#    double-click tools\train\run_train.bat), because a training started from inside another program dies when that program closes.
D:\bp-train\venv\Scripts\python.exe -I tools\train\train.py --model nano --size 416 --time-iters 30
D:\bp-train\venv\Scripts\python.exe -I tools\train\train.py --model nano --size 416 --epochs 35 --resume

# 5. Score, export, try on photos
#    (score both best.pth and last.pth; keep the higher mAP@0.5)
D:\bp-train\venv\Scripts\python.exe -I tools\train\evaluate.py --ckpt D:\bp-train\runs\bp_nano_416\best.pth
D:\bp-train\venv\Scripts\python.exe -I tools\train\export_onnx.py --ckpt D:\bp-train\runs\bp_nano_416\best.pth --version 1
D:\bp-train\venv\Scripts\python.exe -I tools\train\predict.py --onnx data\detector\bathroom-detector-v1.onnx --out data\detector\examples photo1.jpg photo2.jpg
```

| File                    | What                                                                                                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `common.py`             | Folders, our classes ↔ Open Images classes, which images count as "bathroom"                                                                                         |
| `01_get_annotations.py` | Downloads the Open Images box/image CSVs                                                                                                                             |
| `02_select.py`          | Picks bathroom images (+ capped indoor extras for light/mirror/door/window), writes `manifest.csv` (author, licence, URL of every image), `boxes.csv`, `classes.txt` |
| `03_download_images.py` | Downloads the images (long side ≤ 640 px) and writes COCO json for YOLOX                                                                                             |
| `bp_exp.py`             | YOLOX settings (Nano/Tiny, sizes, augmentation)                                                                                                                      |
| `train.py`              | CPU training loop (YOLOX's own trainer needs an NVIDIA GPU); `last.pth` every epoch, `best.pth` on best quick mAP                                                    |
| `evaluate.py`           | mAP@0.5 + precision/recall per class on the held-out test split                                                                                                      |
| `export_onnx.py`        | ONNX export + check against PyTorch + speed, writes `.onnx` and `.json` to `data/detector/`                                                                          |
| `predict.py`            | Runs the ONNX on photos, draws boxes (reference for the app)                                                                                                         |
| `run_train.bat`         | Starts or continues training in its own window                                                                                                                       |

## Data

- Open Images V7 boxes for: Toilet→wc, Sink→basin, Bathtub, Shower, Mirror, Window, Door, Tap,
  Towel, Light bulb + Lamp→light, Bathroom cabinet→cabinet.
- "Bathroom" images = any image with a Toilet/Bathtub/Shower/Sink/Tap/Towel/Bathroom cabinet/
  Plumbing fixture/Bathroom accessory/Soap dispenser box. Lights, mirrors, doors and windows are rare
  there, so capped extra **indoor** images are added for them (`common.EXTRA_CLASSES`).
- Train = Open Images _train_; test = Open Images _validation + test_ (never trained on).
- Licences: annotations CC BY 4.0, images CC BY 2.0 (attribution per image in `manifest.csv`).
  Images are not shipped, only the trained weights. See `THIRD-PARTY-LICENSES.md`.

## Known limits (v1)

- Western photos only. Indian items (geyser, health faucet, Indian WC, floor drain, exhaust fan) are
  not in v1; they need the shop's own labelled photos (step E).
- Open Images boxes are not complete in every photo (some objects are unlabelled), which lowers the
  measured precision a bit and teaches the model to miss some things.
- Showers and mirrors have few training examples (≈ 230 and ≈ 300 boxes).

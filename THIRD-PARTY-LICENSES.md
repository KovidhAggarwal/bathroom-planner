# Third-party licences

Things we ship or build on that are not our own code. Keep this up to date when adding any.

## Photo detector (`data/detector/bathroom-detector-v*.onnx`)

### YOLOX (model architecture, training code and COCO-pretrained starting weights)

- Source: <https://github.com/Megvii-BaseDetection/YOLOX> (commit `6ddff48`), weights from the
  `0.1.1rc0` release (`yolox_nano.pth`).
- Licence: **Apache License 2.0**. Copyright (c) 2021-2022 Megvii Inc. All rights reserved.
- Paper: Ge, Liu, Wang, Li, Sun, "YOLOX: Exceeding YOLO Series in 2021", arXiv:2107.08430.
- We use YOLOX's model, augmentation and loss code unchanged (cloned outside the repo at
  `D:\bp-train\YOLOX`); our own CPU training loop is in `tools/train/`. The exported ONNX model is a
  derivative work of the YOLOX weights and is distributed under Apache-2.0 terms. A copy of the
  Apache-2.0 licence text: <https://www.apache.org/licenses/LICENSE-2.0>.

The COCO-pretrained YOLOX weights were trained by Megvii on the COCO dataset (annotations
CC BY 4.0, <https://cocodataset.org/#termsofuse>).

### Open Images Dataset V7 (training data)

- Source: <https://storage.googleapis.com/openimages/web/index.html>
- The **annotations** (bounding boxes) are licensed by Google LLC under **CC BY 4.0**
  (<https://creativecommons.org/licenses/by/4.0/>).
- The **images** are listed as having a **CC BY 2.0** licence
  (<https://creativecommons.org/licenses/by/2.0/>). Google does not own their copyright; each
  image's author, original URL and licence are recorded in the training manifest
  (`D:\bp-train\dataset\manifest.csv`, built by `tools/train/02_select.py`). The images themselves
  are **not** shipped with the software; only the trained model weights are.
- Citation: Kuznetsova et al., "The Open Images Dataset V4: Unified image classification, object
  detection, and visual relationship detection at scale", IJCV 2020. Benenson, Ferrari,
  "From colouring-in to pointillism: revisiting semantic segmentation supervision", 2022 (V7).
- Attribution: "This software's photo detector was trained with images and annotations from the
  Open Images Dataset (Google LLC, CC BY 4.0 annotations; images by their respective Flickr
  authors under CC BY 2.0)."

### Runtime

- ONNX Runtime (MIT, Microsoft) runs the model; added by the app integration.

Training-only tools (not shipped): PyTorch (BSD-3-Clause), OpenCV (Apache-2.0), pycocotools
(BSD-2-Clause), onnx/onnxsim (Apache-2.0), pandas (BSD-3-Clause), loguru (MIT).

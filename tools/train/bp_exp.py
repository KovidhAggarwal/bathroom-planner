"""YOLOX experiment settings for the bathroom detector (our classes, our data folders)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import CLASSES, ROOT, YOLOX_DIR  # noqa: E402

sys.path.insert(0, str(YOLOX_DIR))
from yolox.exp import Exp  # noqa: E402

# depth, width, depthwise, default size, COCO weights file
MODELS = {
    "nano": (0.33, 0.25, True, 416, "yolox_nano.pth"),
    "tiny": (0.33, 0.375, False, 416, "yolox_tiny.pth"),
}


class BPExp(Exp):
    def __init__(self, model: str = "nano", size: int = 416, max_epoch: int = 40, workers: int = 4):
        super().__init__()
        depth, width, self.depthwise, _, self.weights = MODELS[model]
        self.model_name = model
        self.depth, self.width = depth, width
        self.num_classes = len(CLASSES)
        self.input_size = (size, size)
        self.test_size = (size, size)
        self.multiscale_range = 2  # random sizes size-64 .. size+64 during training
        self.data_dir = str(ROOT)
        self.train_ann = "train.json"
        self.val_ann = "test.json"
        self.data_num_workers = workers
        # nano/tiny recipe from the official exps (lighter augmentation for small models)
        self.mosaic_scale = (0.5, 1.5)
        self.mosaic_prob = 0.5 if model == "nano" else 1.0
        self.enable_mixup = model != "nano"
        self.mixup_prob = 1.0
        self.max_epoch = max_epoch
        self.warmup_epochs = 1
        self.no_aug_epochs = max(2, max_epoch // 10)
        self.basic_lr_per_img = 0.01 / 64.0
        self.test_conf = 0.01
        self.nmsthre = 0.65
        self.exp_name = f"bp_{model}_{size}"

    def get_model(self):
        import torch.nn as nn
        from yolox.models import YOLOPAFPN, YOLOX, YOLOXHead

        if "model" not in self.__dict__:
            inc = [256, 512, 1024]
            backbone = YOLOPAFPN(self.depth, self.width, in_channels=inc, act=self.act,
                                 depthwise=self.depthwise)
            head = YOLOXHead(self.num_classes, self.width, in_channels=inc, act=self.act,
                             depthwise=self.depthwise)
            self.model = YOLOX(backbone, head)
            for m in self.model.modules():
                if isinstance(m, nn.BatchNorm2d):
                    m.eps, m.momentum = 1e-3, 0.03
            self.model.head.initialize_biases(1e-2)
        return self.model

    def get_dataset(self, cache: bool = False, cache_type: str = "ram"):
        from yolox.data import COCODataset, TrainTransform

        return COCODataset(
            data_dir=self.data_dir, json_file=self.train_ann, name="images",
            img_size=self.input_size,
            preproc=TrainTransform(max_labels=50, flip_prob=self.flip_prob, hsv_prob=self.hsv_prob),
        )

    def get_eval_dataset(self, **kwargs):
        from yolox.data import COCODataset, ValTransform

        return COCODataset(data_dir=self.data_dir, json_file=self.val_ann, name="images",
                           img_size=self.test_size, preproc=ValTransform(legacy=False))

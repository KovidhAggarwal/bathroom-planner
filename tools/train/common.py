"""Shared settings for the detector training scripts.

All big data lives on D: (C: is nearly full). Override with the BP_TRAIN_ROOT env var.
"""

import os
from pathlib import Path

ROOT = Path(os.environ.get("BP_TRAIN_ROOT", r"D:\bp-train"))
META = ROOT / "oi-meta"  # Open Images CSVs (annotations, image info)
IMAGES = ROOT / "images"  # downloaded jpgs, one folder per OI split
DATASET = ROOT / "dataset"  # COCO-style json + image list we train on
RUNS = ROOT / "runs"  # YOLOX checkpoints and logs
YOLOX_DIR = ROOT / "YOLOX"  # clone of github.com/Megvii-BaseDetection/YOLOX (Apache-2.0)

REPO = Path(__file__).resolve().parents[2]
TRAIN_DIR = Path(__file__).resolve().parent
DETECTOR_OUT = REPO / "data" / "detector"

# Our class name -> Open Images display names that map to it.
# Order here = class id order in the model (also written to classes.txt).
CLASS_MAP = {
    "wc": ["Toilet"],
    "basin": ["Sink"],
    "bathtub": ["Bathtub"],
    "shower": ["Shower"],
    "mirror": ["Mirror"],
    "window": ["Window"],
    "door": ["Door"],
    "tap": ["Tap"],
    "towel": ["Towel"],
    "light": ["Light bulb", "Lamp"],
    "cabinet": ["Bathroom cabinet"],
}
CLASSES = list(CLASS_MAP)

# An image counts as a "bathroom scene" if it has one of these Open Images labels (boxes).
BATHROOM_ANCHORS = ["Toilet", "Bathtub", "Shower", "Bathroom cabinet", "Sink", "Tap", "Towel",
                    "Plumbing fixture", "Bathroom accessory", "Soap dispenser"]

# Bathroom scenes in Open Images have few lights/mirrors/doors/windows, so we add some extra
# INDOOR images for these classes: the class box must be >= 1 % of the image and the image must
# also contain one of the indoor context labels below (keeps out street doors, car windows...).
EXTRA_CLASSES = {"light": 1500, "mirror": 900, "door": 900, "window": 900, "shower": 300}  # train cap
EXTRA_TEST_CAP = 60  # per class, in the test split
INDOOR_CONTEXT = ["Bed", "Cabinetry", "Ceiling fan", "Chair", "Couch", "Countertop", "Curtain",
                  "Fireplace", "Furniture", "Houseplant", "Kitchen & dining room table", "Shelf",
                  "Table", "Window blind", "Stairs", "Studio couch"]

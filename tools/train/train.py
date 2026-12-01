"""Train YOLOX (Nano/Tiny) on the bathroom dataset, on CPU.

YOLOX's own trainer needs an NVIDIA GPU, so this is a small CPU loop around YOLOX's model,
data augmentation (mosaic, flips, colour), loss, EMA and LR schedule.

- Starts from the official COCO-pretrained weights (D:\\bp-train\\weights\\yolox_<model>.pth).
- Saves D:\\bp-train\\runs\\bp_<model>_<size>\\last.pth after every epoch (resume with --resume)
  and best.pth whenever the quick test-set mAP@0.5 improves.

Measure speed first:
  D:\\bp-train\\venv\\Scripts\\python.exe tools\\train\\train.py --model nano --size 416 --time-iters 30
Full run (resumable):
  D:\\bp-train\\venv\\Scripts\\python.exe tools\\train\\train.py --model nano --size 416 --epochs 30 --resume
"""

import argparse
import json
import random
import sys
import time
from pathlib import Path

import torch
from loguru import logger

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bp_exp import BPExp  # noqa: E402
from common import ROOT, RUNS  # noqa: E402
from evaluate import run_on_dataset, score  # noqa: E402
from yolox.utils import ModelEMA  # noqa: E402


def load_coco_weights(model, path: Path) -> None:
    sd = torch.load(path, map_location="cpu", weights_only=False)["model"]
    own = model.state_dict()
    keep = {k: v for k, v in sd.items() if k in own and own[k].shape == v.shape}
    model.load_state_dict(keep, strict=False)
    logger.info(f"COCO weights: loaded {len(keep)}/{len(own)} tensors (class layers start fresh)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="nano", choices=["nano", "tiny"])
    ap.add_argument("--size", type=int, default=416)
    ap.add_argument("--epochs", type=int, default=30)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--time-iters", type=int, default=0, help="only time this many iterations")
    ap.add_argument("--eval-every", type=int, default=5)
    ap.add_argument("--eval-images", type=int, default=600, help="test images for quick mAP")
    args = ap.parse_args()

    torch.set_num_threads(args.threads)
    random.seed(0)
    torch.manual_seed(0)
    exp = BPExp(model=args.model, size=args.size, max_epoch=args.epochs, workers=args.workers)
    out = RUNS / exp.exp_name
    out.mkdir(parents=True, exist_ok=True)
    logger.add(out / "train_log.txt")

    model = exp.get_model()
    model.train()
    start_epoch, best = 0, -1.0
    last = out / "last.pth"
    ck = None
    if args.resume and last.exists():
        ck = torch.load(last, map_location="cpu", weights_only=False)
        model.load_state_dict(ck["model"])
        start_epoch, best = ck["epoch"], ck.get("best", -1.0)
        logger.info(f"resumed from {last} at epoch {start_epoch}")
    else:
        load_coco_weights(model, ROOT / "weights" / exp.weights)

    model.to(memory_format=torch.channels_last)
    no_aug_from = exp.max_epoch - exp.no_aug_epochs
    loader = exp.get_data_loader(args.batch, False, no_aug=start_epoch >= no_aug_from)
    iters = len(loader)
    optimizer = exp.get_optimizer(args.batch)
    if ck is not None and "optimizer" in ck:
        optimizer.load_state_dict(ck["optimizer"])
    sched = exp.get_lr_scheduler(exp.basic_lr_per_img * args.batch, iters)
    ema = ModelEMA(model, 0.9998)
    if ck is not None and "ema" in ck:
        ema.ema.load_state_dict(ck["ema"])
    ema.updates = iters * start_epoch
    if start_epoch >= no_aug_from:
        model.head.use_l1 = True

    logger.info(f"{len(loader.dataset)} train images, batch {args.batch}, {iters} iters/epoch, "
                f"epochs {exp.max_epoch} (no-aug last {exp.no_aug_epochs}), threads {args.threads}")
    lo, hi = exp.input_size[0] // 32 - exp.multiscale_range, exp.input_size[0] // 32 + exp.multiscale_range
    tsize = exp.input_size
    it = iter(loader)

    for epoch in range(start_epoch, exp.max_epoch):
        if epoch == no_aug_from and start_epoch < no_aug_from:
            logger.info("last epochs: mosaic off, L1 loss on")
            loader.close_mosaic()
            model.head.use_l1 = True
        model.train()
        t0 = time.time()
        n_iters = args.time_iters or iters
        for i in range(n_iters):
            inps, targets = next(it)[:2]
            inps, targets = exp.preprocess(inps.float(), targets.float(), tsize)
            inps = inps.contiguous(memory_format=torch.channels_last)  # ~20 % faster on CPU
            outs = model(inps, targets)
            loss = outs["total_loss"]
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            ema.update(model)
            lr = sched.update_lr(epoch * iters + i + 1)
            for g in optimizer.param_groups:
                g["lr"] = lr
            if (i + 1) % 10 == 0:
                tsize = (random.randint(lo, hi) * 32,) * 2
                el = time.time() - t0
                logger.info(
                    f"ep {epoch + 1}/{exp.max_epoch} it {i + 1}/{iters} loss {loss.item():.2f} "
                    f"(iou {outs['iou_loss'].item():.2f} obj {outs['conf_loss'].item():.2f} "
                    f"cls {outs['cls_loss'].item():.2f}) lr {lr:.5f} "
                    f"{el / (i + 1):.2f}s/it, epoch ETA {(iters - i - 1) * el / (i + 1) / 60:.0f} min"
                )
        if args.time_iters:
            sec = (time.time() - t0) / n_iters
            msg = {"sec_per_iter": sec, "iters_per_epoch": iters,
                   "epoch_minutes": sec * iters / 60, "size": args.size, "batch": args.batch}
            logger.info(f"TIMING {json.dumps(msg)}")
            return

        state = {"model": model.state_dict(), "ema": ema.ema.state_dict(),
                 "optimizer": optimizer.state_dict(), "epoch": epoch + 1, "best": best,
                 "model_name": args.model, "size": args.size, "max_epoch": exp.max_epoch}
        torch.save(state, out / "last.tmp")
        (out / "last.tmp").replace(last)
        logger.info(f"epoch {epoch + 1} done in {(time.time() - t0) / 60:.1f} min, saved last.pth")

        if (epoch + 1) % args.eval_every == 0 or epoch + 1 == exp.max_epoch:
            coco, ids, dets = run_on_dataset(ema.ema, exp, args.eval_images)
            res = score(coco, ids, dets)
            logger.info(f"epoch {epoch + 1}: quick mAP50 {res['mAP50']:.3f} on {len(ids)} test images")
            with open(out / "quick_eval.jsonl", "a") as f:
                f.write(json.dumps({"epoch": epoch + 1, "mAP50": res["mAP50"]}) + "\n")
            if res["mAP50"] > best:
                best = state["best"] = res["mAP50"]
                torch.save(state, out / "best.pth")
                torch.save(state, last)
                logger.info("new best.pth")
    logger.info("training finished")


if __name__ == "__main__":
    main()

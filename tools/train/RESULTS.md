# Detector results

A new model only replaces the old one if it scores better on the same test set.

## v1: `bathroom-detector-v1.onnx` (1 Dec 2026)

YOLOX-Nano, 416 px, COCO-pretrained, fine-tuned on CPU for 25 of 35 planned epochs. Training took
about 12.5 h in total on an i5-13420H, at 12-21 min per epoch. The epoch-25 checkpoint was kept
because it scored best.

**Test set:** 620 held-out Open Images photos (451 bathroom + 169 indoor, 1,250 boxes), never used
in training. Caveat: the "best" checkpoint was chosen with a quick score on 600 of these same
photos. The difference is small (epoch 25: 0.435, final epoch 35: 0.420), but treat the numbers
as slightly optimistic. The shop's own held-out photos (plan step E) will be the real test.

| Overall      | Value     |
| ------------ | --------- |
| mAP@0.5      | **0.435** |
| mAP@0.5:0.95 | 0.265     |

Precision and recall are at confidence ≥ 0.3 with IoU ≥ 0.5. "Found" = recall, "right when it
says so" = precision.

| Class   | Test boxes | Precision | Recall | AP@0.5 | Plain words                                                 |
| ------- | ---------: | --------: | -----: | -----: | ----------------------------------------------------------- |
| wc      |         99 |      0.57 |   0.79 |   0.75 | Good: finds 8 in 10                                         |
| bathtub |         85 |      0.78 |   0.74 |   0.79 | Good                                                        |
| towel   |         40 |      0.46 |   0.68 |   0.61 | OK                                                          |
| window  |        300 |      0.67 |   0.46 |   0.51 | Finds about half                                            |
| basin   |        186 |      0.53 |   0.49 |   0.41 | Finds about half. Open Images "Sink" includes kitchen sinks |
| light   |         66 |      0.47 |   0.38 |   0.40 | Weak                                                        |
| tap     |        212 |      0.56 |   0.28 |   0.32 | Weak: taps are small at 416 px                              |
| mirror  |         31 |      0.45 |   0.29 |   0.32 | Weak: few training examples (≈300)                          |
| door    |        128 |      0.35 |   0.25 |   0.27 | Weak                                                        |
| cabinet |         62 |      0.45 |   0.23 |   0.22 | Weak                                                        |
| shower  |         41 |      0.26 |   0.29 |   0.18 | Poor: few examples (≈230), very varied looks                |

Final epoch 35, for comparison: mAP@0.5 0.420 (wc 0.72, bathtub 0.78, basin 0.40, shower 0.16).

Quick mAP@0.5 during training (600 test photos): epoch 5: 0.21, epoch 10: 0.29, epoch 15: 0.36,
epoch 20: 0.43, epoch 25: 0.44, epoch 30: 0.43, epoch 35: 0.42. It stopped improving after
epoch 20, so more epochs on this data will not help. More and better data will.

### The 4 real shop photos (Indian bathroom)

Pictures with boxes are in `data/detector/examples/` (confidence ≥ 0.3) and
`data/detector/examples-low-conf/` (≥ 0.15). These are not in Git because they are real photos.

| Photo       | Found (≥ 0.3)              | Extra at ≥ 0.15           | Missed / wrong                                              |
| ----------- | -------------------------- | ------------------------- | ----------------------------------------------------------- |
| basin-wall  | basin 0.68 ✔               | none                      | mirror, towel ring, light missed                            |
| wc-wall     | wc 0.84 ✔, wall tap 0.37 ✔ | half-visible basin 0.27 ✔ | health faucet (not a v1 class)                              |
| door-wall   | none                       | door 0.22 ✔               | door missed at 0.3 (dark, clothes hanging on it)            |
| window-wall | none                       | none                      | window called **door** 0.80 ✘, exhaust fan (not a v1 class) |

On these photos it got 4 things right, 1 wrong and 4 missed (counting the ≥ 0.15 finds).

### Speed (this laptop, CPU, onnxruntime 1.32)

- Model only: about **185 ms** per photo. With resize and NMS in Python: 40-170 ms per photo after
  the first one.
- ONNX vs PyTorch: largest output difference 0.0008 px, so they give the same results.

### What to do next (to get much better)

1. **Shop photos:** label 150-300 of the shop's own photos (Label Studio). Indian bathrooms look
   different: wall-mounted taps, health faucets, geysers, Indian WCs, aluminium/PVC windows. This
   is the biggest gain, and the only way to get the Indian classes.
2. **Review screen:** in the app, show boxes from **0.2** confidence as suggestions the user
   ticks or unticks. Recall matters more than precision there.
3. Try 512 px (helps small taps and mirrors, about 1.5× slower to train) once there is more data.

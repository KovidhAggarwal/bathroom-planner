# Photo → rough 2D plan (offline, our own trained model)

Written 1 Dec 2026. Status: **plan, waiting for the user's OK on the open questions at the end.**
Replaces `BathroomShop/PHOTO-DETECT-PLAN.md` (written for the old prototype) but keeps its good ideas.

## Goal

The shop uploads a customer's bathroom photo(s). The software:

1. finds the things in the photo with **our own model running on the shop laptop** (no Gemini,
   Claude or any online API): WC, basin, shower, bathtub, mirror, window, door, tap, lights,
   towel rail, geyser…;
2. turns them into a **rough 2D plan** (room size + where each thing is), which the user checks
   and corrects in a few taps;
3. marks the **soil pipe and floor drain as fixed** (they can't move in real life);
4. then the user swaps in real products and tiles as today.

Not exact models: "this is a wall-hung basin", not "this is Cera S2040106".

## What ML can and can't do here (honest)

| Thing                                                                        | How we get it                                                                                                  | Reliability to expect                                     |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| WC, basin, bathtub, shower, mirror, window, door, tap, towel, light, cabinet | **Object detector** trained by us                                                                              | Good on clear photos after training (target ≥ 80 % found) |
| Geyser, health faucet, exhaust fan, tube light, floor drain                  | Same detector, but **public datasets don't have these** → needs the shop's own labelled photos                 | Poor until we have ~100+ labelled examples each           |
| **Soil pipe**                                                                | Usually hidden behind/under the WC → **inferred from the WC** (the WC sits on it), user confirms               | Good when a WC is visible                                 |
| **Floor drain**                                                              | Small grate, often not visible → detector (after own photos) **or one tap** by the user                        | Medium → user confirms                                    |
| Room size (mm)                                                               | **Geometry, not ML**: floor tiles of known size (or door height) give the scale                                | Within ~10 % when 4 tile corners are visible              |
| Walls / floor / corners                                                      | Geometry (straight lines, vanishing points) + user taps 4 floor corners; a wall/floor segmentation model later | Taps are reliable; auto later                             |

A single photo never shows the whole room. Customers usually send **one photo per wall**; the
plan joins them (phase D).

## Pipeline

```
photo ──► detector (ONNX, local) ──► boxes + labels + confidence
   │
   └─► geometry: floor homography from tile corners (+ snap to detected tile lines)
              room corners (taps, later auto)
                     │
boxes ──► floor items: bottom-centre of box → floor point → plan x,y
          wall items:  box → which wall it is on → position along wall + height
          WC ──► soil pipe point behind it (fixed)
                     │
review screen (photo with boxes): untick wrong ones, drag points, tap missing ones
                     │
"Build plan" ──► Plan (room, openings, shower area, fixtures as placeholders, soil/drain FIXED)
                     │
existing editor: swap placeholders for real products, add tiles, 3D, walk inside
```

## The model

- **Architecture: YOLOX** (Apache-2.0, a YOLO-family detector). Start with **YOLOX-Nano / Tiny**
  (fast enough to train on this CPU and to run in ~0.3–1 s per photo). Not Ultralytics YOLO
  (AGPL) and not YOLOv6/7/9 (GPL), because the software may be sold.
- Start from YOLOX's COCO-pretrained weights (Apache-2.0; COCO already knows toilet and sink),
  then fine-tune on our classes.
- **Run it** inside our local API with **onnxruntime-node** (MIT), using all CPU cores. Photos never
  leave the PC.

### Classes (v1)

`wc, basin, bathtub, shower (head/area), mirror, window, door, tap, towel, light, cabinet`

- (need shop photos) `geyser, health_faucet, exhaust_fan, floor_drain, tube_light`.

### Training data

1. **Open Images V7** (Google): bathroom classes with boxes — Toilet, Sink, Bathtub, Shower, Mirror,
   Window, Door, Tap, Towel, Lamp/Light bulb, Bathroom cabinet. Annotations CC BY 4.0, images mostly
   CC BY 2.0: fine for training a commercial model, with attribution in THIRD-PARTY-LICENSES.md.
   About 5,000–8,000 images after filtering.
2. **The shop's own photos** (most important for Indian bathrooms: health faucets, geysers, Indian
   WCs, floor drains). 150–300 photos to start, with the customers' OK, names/phones removed.
   Labelled in **Label Studio** (Apache-2.0, runs locally) or CVAT.
3. **Held-out test set**: ~50 shop photos never used for training. Every model is scored on it
   (recall and precision per class, mAP@0.5). A new model only replaces the old one if it scores
   better. Scores go in `tools/train/RESULTS.md`.

### Where to train

- **This laptop (CPU, no GPU):** YOLOX-Nano at 416 px, ~6k images, ~50 epochs ≈ one night (estimate;
  measure on the first epoch). Free and private.
- **Optional:** a free Google Colab GPU notebook for bigger models (needs the user's Google login).
  Only training happens there; the finished model still runs fully offline.

## Geometry (no ML)

- **Floor homography**: 4 corners of a block of floor tiles + tile size (300×300, 600×600, 600×1200,
  800×800 are common) → photo pixel ↔ floor mm. Port of the prototype's `msSolve`, as pure tested TS
  in `packages/photo-measure`.
- **Snap helper**: classic edge + line detection finds tile lines; taps snap to line crossings.
- **Room corners**: the user taps where walls meet the floor (prototype order: far-left, far-right,
  near-right, near-left). Later: auto from lines.
- **Wall items** (window, mirror, tap, geyser): the box is assigned to the wall it sits on; its position
  along the wall comes from dropping the box's centre down to the wall–floor line; height from the
  wall's own scale (door height 2100 / tile rows).

## Fixed services (soil pipe, floor drain)

- New flag: soil pipe and drain are **fixed** by default. On the plan they show a lock and can't be
  dragged. The checks already price moving the WC away from the soil pipe.
- To correct a wrong position there is an explicit "Move fixed pipes" switch with a warning.
- From the photo: soil = behind the detected WC's outlet; drain = detected grate or one tap.

## Build order (each step ends with something to try)

- **A. Fixed pipes** in the editor (small, do first).
- **B. Photo upload + review screen + geometry by taps** (works without ML: the user taps WC,
  basin, shower, door…). Uses `packages/photo-measure` (tested) → plan.
- **C. Detector v1**: download Open Images subset, train YOLOX-Nano overnight, export ONNX, run
  in the API, pre-fill the review screen. Score on the test set and show the user.
- **D. Several photos per room** (one per wall) joined into one plan.
- **E. Detector v2** with the shop's own labelled photos (Indian items, drains), wall/floor auto.

## Licences

YOLOX (Apache-2.0), onnxruntime-node (MIT), OpenCV (Apache-2.0) if used, Label Studio
(Apache-2.0, a tool only). Open Images: CC BY 4.0 annotations / CC BY 2.0 images → attribution.
Avoid: Ultralytics YOLO (AGPL), YOLOv6/7/9 (GPL), ADE20K and other "research only" datasets.

## Open questions for the user

1. Train on this laptop overnight (slow, private, no accounts) or also use free Colab GPU?
2. Can the shop collect 150–300 real bathroom photos (with customer OK) for training and testing?
3. Usual floor tile sizes in your customers' bathrooms?
4. Fixed pipes: lock them by default, with a "Move fixed pipes" switch to correct mistakes — OK?

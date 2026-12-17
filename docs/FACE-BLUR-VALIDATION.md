# Face / Plate Blur — validation gate

## Current status

The tool and `POST /api/infer/face-blur` remain **planned/disabled**. No detector model or real-world image benchmark is shipped by this change. Synthetic geometry tests validate only the benchmark arithmetic; they are not evidence of detection accuracy, demographic performance, or privacy protection.

A GitHub API inspection of [OpenCV Zoo's YuNet model directory](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) found a model README and a directory MIT license. The README describes YuNet as a **face detector only**, with its stated training/evaluation range and limitations; it does not provide license permission for an unrelated license-plate model. The `face_detection_yunet_2023mar.onnx` repository entry is a Git LFS pointer (SHA-256 `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`, 232,589 bytes), not the model bytes. The sandbox cannot reach the redirected Git LFS media host. Consequently the binary has not been copied into the repository or loaded by ONNX Runtime here.

## Benchmark harness

`scripts/benchmark-detector.mjs` accepts a local, externally reviewed benchmark and an ESM detector adapter. It computes class-specific TP/FP/FN, precision, recall and F1 using one-to-one maximum-cardinality matching at an IoU threshold. It includes negative images, so detections on images with no labelled objects count as false positives. Optional minimum-recall arguments can be used as release gates once owners agree thresholds.

```json
{
  "images": [
    {
      "file": "images/example.jpg",
      "annotations": [
        { "class": "face", "bbox": [10, 20, 40, 50] },
        { "class": "plate", "bbox": [100, 120, 80, 24] }
      ]
    },
    { "file": "images/negative.jpg", "annotations": [] }
  ]
}
```

Boxes use pixel coordinates `[x, y, width, height]`; classes are `face` or `plate`. An adapter exports `async detect(imagePath, entry)` and returns boxes with optional confidence scores. Example invocation:

```sh
node scripts/benchmark-detector.mjs \
  --benchmark /path/to/approved-set.json \
  --adapter /path/to/detector-adapter.mjs \
  --iou 0.5 \
  --min-face-recall 0.95 \
  --min-plate-recall 0.95
```

The benchmark path and images are not checked into the repository. Before real measurements, document each model's source/revision, exact license and attribution, checksum, input/output contract, confidence threshold, and known limitations. Document benchmark dataset source/license, collection consent, privacy handling, annotation protocol, subgroup and condition coverage (including small/occluded/night/angled examples), and agreed release thresholds. Do not publish sensitive sample images or faces without a clear right to do so.

## Privacy and release gates

- Process images only after explicit disclosure/consent if any image leaves the browser; prefer local inference if the selected runtime supports it.
- Do not persist or log uploaded pixels, detected boxes, embeddings, or sample images. Keep telemetry aggregate-only and opt-in.
- Apply conservative padding to detections before blur; display every proposed region for user review and allow manual add/remove before export.
- Keep the feature `planned` and the endpoint returning 501 until both face and plate models are licensed, integrated, and evaluated on approved held-out data; test false negatives and false positives, not just synthetic true positives.
- A passing benchmark is not a guarantee that every face or plate is detected. Preserve a clear warning that users must inspect the output before sharing.
- Activation requires product-owner approval of measured results and privacy review; this preparatory harness does not itself authorize activation.

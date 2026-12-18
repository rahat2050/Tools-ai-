# Face / Plate Blur — model validation gate

**Validation date:** 2026-12-14 (UTC)

**Release decision:** keep the registry entry `planned`; do not accept uploads from the public page.

This note records why the Face / Plate Blur server path is retained for engineering validation but is
not advertised as a general privacy-protection feature. A detector that works on one model demo is not
enough for a tool whose output may be shared as if faces or plates were removed.

## Provenance and licensing

The checked-in bytes are reproducible by their SHA-256 values and match the official OpenCV Zoo Git LFS
pointers read from the `main` branch on the validation date:

| Asset | Official OpenCV Zoo path | LFS SHA-256 / size | Checked-in SHA-256 / size | License evidence |
|---|---|---|---|---|
| Face YuNet | [`models/face_detection_yunet/face_detection_yunet_2023mar.onnx`](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` / 232,589 bytes | exact match | [`models/face_detection_yunet/LICENSE`](https://github.com/opencv/opencv_zoo/blob/main/models/face_detection_yunet/LICENSE), MIT; checked-in copy `v1/yunet-LICENSE.txt` |
| LPD-YuNet plate | [`models/license_plate_detection_yunet/license_plate_detection_lpd_yunet_2023mar.onnx`](https://github.com/opencv/opencv_zoo/tree/main/models/license_plate_detection_yunet) | `6d4978a7b6d25514d5e24811b82bfb511d166bdd8ca3b03aa63c1623d4d039c7` / 4,146,213 bytes | exact match | [`models/license_plate_detection_yunet/LICENSE`](https://github.com/opencv/opencv_zoo/blob/main/models/license_plate_detection_yunet/LICENSE), Apache-2.0; checked-in copy `v1/lpd-yunet-LICENSE.txt` |

The model files were obtained through public GitHub mirrors during implementation, rather than from an
official LFS checkout. Matching the official pointer OIDs establishes byte identity with the official
model claims; it does not replace a legal/redistribution review. The exact source paths, hashes, and
license texts are also recorded in [`v1/MODEL-LICENSES.md`](../v1/MODEL-LICENSES.md).

## End-to-end validation performed

The server path was exercised with the actual checked-in ONNX models through Node ORT. The raw RGBA and
PNG request paths both return a no-store PNG, and the output keeps the source alpha channel. The face
post-processing and LPD quadrilateral decode were compared with the OpenCV Zoo reference scripts:

- Face YuNet uses BGR planar 0–255 input, strides 8/16/32, geometric-mean class/objectness scores,
  bounding-box decode, and IoU NMS.
- LPD-YuNet uses the 4,385 320×240 priors, the four decoded plate corners, geometric-mean confidence,
  and rectangle NMS before converting the result back to source-image coordinates.
- Real fixtures showed aligned blur rectangles: six people in the OpenCV `group1.jpg` fixture,
  twenty-two monkey faces in `group2.jpg`, thirty-six people in `group3.jpg`, and four official-style
  Chinese plate fixtures each produced the expected visible region count in the manual run.
- The UI/API contract, consent gate, disabled planned-page behavior, checksum-verified model routes,
  PNG output, alpha preservation, bounds, and synthetic post-processing are covered by the repository
  regression tests (`npm test`).

The fixture images were temporary files from public GitHub repositories and are deliberately not copied
into this repository. The counts above are a smoke validation, not a benchmark or a claim of recall.

## Blocking quality result

The LPD-YuNet model is documented upstream as primarily trained on Chinese plates. To test whether the
prototype could safely be described without a regional qualifier, three full-frame German-plate fixtures
from the public [`RobertLucian/license-plate-dataset`](https://github.com/RobertLucian/license-plate-dataset)
were sent through the same endpoint. Each visibly contained a plate; the detector returned **0 regions
on all 3**. A Brazilian cropped-plate montage also returned no regions, although its tiny tiles are not
a fair full-frame benchmark.

That result is a release blocker for a globally worded Face / Plate Blur tool: a successful PNG response
with zero regions could be mistaken for successful privacy protection. The page therefore stays `planned`,
its file input and drop/paste handlers remain disabled, and the route is documented as validation-only.
The registry must not be changed to `available` until a replacement or scoped detector has:

1. an approved provenance and redistribution record;
2. independent face and plate fixtures covering the deployment's real plate regions and image sizes;
3. measured detection/false-positive thresholds and coordinate/blur inspection; and
4. a product warning and review process appropriate for missed detections.

This detector quality gate applies only to Face / Plate Blur. It does not gate the separate browser-only
converter/PDF workflows, which remain available without uploading the selected files.

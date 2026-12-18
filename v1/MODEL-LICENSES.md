# Privacy detector model attribution and provenance

These assets are checked in for the Face / Plate Blur **validation prototype**. The public tool remains
quality-gated and `planned`; a model file or a successful API response is not a claim that every face or
license plate will be found.

## Assets

- `yunet.onnx` — OpenCV Zoo `face_detection_yunet_2023mar.onnx`, SHA-256
  `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`, 232,589 bytes. The official
  model-directory license is MIT; see `yunet-LICENSE.txt` and
  <https://github.com/opencv/opencv_zoo/blob/main/models/face_detection_yunet/LICENSE>.
- `lpd_yunet.onnx` — OpenCV Zoo `license_plate_detection_lpd_yunet_2023mar.onnx`, SHA-256
  `6d4978a7b6d25514d5e24811b82bfb511d166bdd8ca3b03aa63c1623d4d039c7`, 4,146,213 bytes. The official
  model-directory license is Apache-2.0; see `lpd-yunet-LICENSE.txt` and
  <https://github.com/opencv/opencv_zoo/blob/main/models/license_plate_detection_yunet/LICENSE>.
  OpenCV Zoo documents that this model was trained primarily on Chinese plates; international coverage
  is not established.

The local license files are byte-for-byte copies of the official GitHub license blobs (face blob
`4cdf89a445b7e84d2352700309440f8428be5f71`; plate blob
`5e53223d90cdf3b74b932b5a18bc892933750882`). The official model paths are recorded in
`docs/PRIVACY-MODEL-VALIDATION.md`.

## Reproducibility note

The binary bytes were obtained from public GitHub mirrors during implementation. Their SHA-256 values
match the SHA-256 OIDs in the official OpenCV Zoo Git LFS pointer files, which establishes byte identity
with those official model references. It does not by itself constitute legal advice or a completed
redistribution approval. Obtain the binaries from an approved official source and repeat the hash check
if the distribution policy requires an official LFS download before enabling the product.

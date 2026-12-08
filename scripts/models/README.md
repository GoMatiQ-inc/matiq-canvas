# Offline Real-ESRGAN package export

This is Linux development tooling, not a desktop runtime dependency. Canvas runs
the converted model through its existing local ONNX runtime. It never invokes
Python, PyTorch, BasicSR or another installed application for upscaling.

Use a separate Python 3.12 environment. Install torch 2.9.0+cpu from the official
https://download.pytorch.org/whl/cpu index, then the exact packages in
export-requirements.txt. Keep the environment outside the source checkout.

Supply the upstream realesr-general-x4v3.pth checkpoint from release v0.2.5.0:
https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth

    python scripts/models/export-realesrgan.py /path/to/realesr-general-x4v3.pth models/realesrgan-general-x4v3-onnx

The script verifies the checkpoint hash, uses weights-only loading, strictly
loads the pinned SRVGGNetCompact architecture, and exports dynamic spatial axes
at ONNX opset 17. It downloads nothing. Output under models/ is ignored.

The optional install package contains model.onnx, LICENSE and NOTICE. Their
exact lengths/hashes and conversion provenance are recorded in
models/realesrgan-general-x4v3.json. The source architecture keeps its upstream
BSD-3-Clause license; this does not replace Canvas's MatiQ No-Sale License.
Generated tensors are synthetic comparison fixtures, not installation payloads.

Set CANVAS_REALESRGAN_ROOT to the generated folder for the focused model tests.
The installed app asks for an explicit package-folder choice and license
acknowledgment. No weights are bundled in the app or suite package.

The candidate currently uses CPU inference, SDR RGB samples, a 34-pixel receptive
field around tiles, and one-megapixel inputs up to 1024 pixels per side. Alpha
uses scalar bilinear resampling. Meaningful HDR/out-of-range inputs are refused;
only four float32 ulps at SDR boundaries are normalized. Target sizes other than
the model's x4 result use a subsequent native Lanczos resize.

Independent model/runtime provenance, image quality, hardware/resource behavior
and both packaged desktop forms still require final qualification. Conversion
and focused comparison results do not establish release readiness.

# Optional relative-depth package

Depth Anything V2 Small uses the same existing local ONNX runtime and explicit
folder-install flow. The candidate is the FP32 ONNX conversion at revision
4472b7362082ad9968fee890ca0f1e5aca36b93d of:
https://huggingface.co/onnx-community/depth-anything-v2-small

Prepare a separate optional folder with onnx/model.onnx renamed to model.onnx,
the pinned preprocessor_config.json, and the exact LICENSE and NOTICE described
in models/depth-anything-v2-small.json. Model hashes, sizes and source/license
links are public metadata. No weights belong in the app or source repository.
Set CANVAS_DEPTH_ROOT to that verified package for focused model/renderer tests.
No download is performed by those tests or by Canvas. The package's upstream
Apache-2.0 license remains separate from Canvas's MatiQ No-Sale License.

The bounded preview preserves aspect to the nearest 14-pixel patch, with a
longest side of 518. Canvas uses the pinned ImageNet channel normalization.
This is a bounded preview policy rather than the conversion's default
closest-scale resize. Output is relative inverse depth normalized within this
image: zero is far and one is near. It is not metric distance. Range boundaries,
depth feather and inversion produce a retained reusable image selection or
editable image mask; the original
source stays intact. Removing weights does not remove an accepted mask.

Independent conversion/weight provenance, reference quality comparisons,
hardware/resource behavior, optional-package delivery and packaged desktop
qualification remain required. Focused inference/range checks do not qualify
relative-depth accuracy or physical GPU performance.

# Optional LaMa object removal

The pinned FP32 ONNX candidate comes from revision
c3c0c9e468934d62e79c329e35d82dd09ff8c444 of:
https://huggingface.co/Carve/LaMa-ONNX

Prepare a separate folder with lama_fp32.onnx and the exact upstream LICENSE
and attributed NOTICE described by models/lama-fp32.json. Set CANVAS_LAMA_ROOT
to the verified candidate for focused tests. Tests and Canvas download nothing;
installation requires an explicit folder choice and license acknowledgement.
The upstream code/conversion card declares Apache-2.0. This does not replace
Canvas's MatiQ No-Sale License. Conversion/weight provenance, visual quality,
resource/platform behavior and optional-package distribution remain unqualified.

Select an area in Photo, then Local models → LaMa → Remove selected area locally.
Preview before applying to the current image or a new document. A retained
native result reopens without weights. Current-image output keeps the previous
Photo graph for undo and Restore image before removal; portable backups include
its independent import/history references. The native checkpoint also embeds
the pre-removal composition as a hidden editable Smart Object.

The existing local ONNX runtime consumes 512 × 512 SDR RGB and a binary mask.
Canvas chooses a square around selection bounds with 64 pixels of context per
side, at least 512 pixels. Larger context is reduced to model size; smaller
images use reflected borders. Conservative mask downsampling retains small
selected pixels. Generated RGB is bilinearly mapped back and blended through
the original soft coverage in the native working representation. Original
alpha and unselected samples remain unchanged. HDR context is refused rather
than clipped. Context resizing, boundary reflection, feathered coverage and
large removals still need independent visual/resource qualification.

Current bounds remain 4096 pixels per side, 16 megapixels and a 128 MiB retained
pre-removal native embedding. No external editor, Python/Torch runtime,
subscription or account is required by Canvas.

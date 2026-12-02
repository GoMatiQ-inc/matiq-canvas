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

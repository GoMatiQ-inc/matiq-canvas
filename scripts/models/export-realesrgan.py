"""Offline, explicit conversion of the pinned upstream compact model; no downloads."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

import numpy as np
import onnx
import torch

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("weights", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
digest = hashlib.sha256(args.weights.read_bytes()).hexdigest()
if digest != "8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292":
    raise ValueError("Choose the exact pinned upstream realesr-general-x4v3.pth file.")
if torch.__version__ != "2.9.0+cpu" or onnx.__version__ != "1.19.1":
    raise ValueError("Use the recorded torch 2.9.0+cpu / onnx 1.19.1 export environment.")
spec = importlib.util.spec_from_file_location("canvas_srvgg", Path(__file__).resolve().parents[2] / "vendor/realesrgan/srvgg_arch.py")
architecture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(architecture)
torch.set_num_threads(2)
model = architecture.SRVGGNetCompact(num_in_ch=3, num_out_ch=3, num_feat=64, num_conv=32, upscale=4, act_type="prelu")
checkpoint = torch.load(args.weights, map_location="cpu", weights_only=True)
model.load_state_dict(checkpoint.get("params_ema", checkpoint.get("params", checkpoint)), strict=True)
model.eval()
args.output.mkdir(parents=True, exist_ok=True)
target = args.output / "model.onnx"
torch.onnx.export(model, (torch.zeros(1, 3, 16, 16),), str(target), dynamo=False, opset_version=17, input_names=["input"], output_names=["output"], dynamic_axes={"input": {2: "height", 3: "width"}, "output": {2: "out_height", 3: "out_width"}}, external_data=False)
onnx.checker.check_model(onnx.load(target))
# A deterministic independent PyTorch reference for the actual shipped ONNX runtime.
sample = np.random.default_rng(99).random((1, 3, 13, 17), dtype=np.float32)
with torch.inference_mode():
    expected = model(torch.from_numpy(sample)).numpy()
sample.astype("<f4").tofile(args.output / "reference-input.f32")
expected.astype("<f4").tofile(args.output / "reference-output.f32")
(args.output / "LICENSE").write_bytes((Path(__file__).resolve().parents[2] / "vendor/realesrgan/LICENSE").read_bytes())
(args.output / "NOTICE").write_text("Real-ESRGAN General x4v3 ONNX package\nCopyright (c) 2021, Xintao Wang. BSD-3-Clause; see LICENSE.\nUpstream: https://github.com/xinntao/Real-ESRGAN\nArchitecture revision: a4abfb2979a7bbff3f69f58f58ae324608821e27\nCheckpoint: https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth\nCheckpoint SHA-256: 8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292\nConverted without retraining by Canvas scripts/models/export-realesrgan.py using torch 2.9.0+cpu and onnx 1.19.1, opset 17.\n")
data = target.read_bytes()
record = {"architectureRevision": "a4abfb2979a7bbff3f69f58f58ae324608821e27", "weightsSha256": digest, "torch": torch.__version__, "onnx": onnx.__version__, "opset": 17, "modelBytes": len(data), "modelSha256": hashlib.sha256(data).hexdigest(), "referenceShape": list(sample.shape)}
(args.output / "conversion.json").write_text(json.dumps(record, indent=2) + "\n")
print(json.dumps(record, indent=2))

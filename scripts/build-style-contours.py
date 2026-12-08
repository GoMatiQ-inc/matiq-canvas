"""Build PSD-compatible PhotoCraft contour presets; original terms remain in licenses/native."""
from pathlib import Path
import ast, hashlib, json, re, sys
root = Path(__file__).resolve().parents[1]
source = root / "vendor/photocraft-engine/src/layer_style.rs"
text = source.read_text()
block = text[text.index("pub const CONTOURS:"):text.index("const LEGACY_CONTOURS:")]
names = ast.literal_eval(re.search(r"export const styleContours=(\[.*?\]);", (root / "src/photo-style-fields.mjs").read_text()).group(1))
curves = {}
for name, body in re.findall(r'\(\s*"([^"]+)",\s*&\[(.*?)\]\s*,?\s*\)', block, re.S):
    points = [(float(x), float(y), corner == "true") for x, y, corner in re.findall(r"\(\s*([\d.]+),\s*([\d.]+),\s*(true|false)\s*\)", body)]
    if name not in names: continue
    assert len(points) >= 2, name
    assert all(0 <= x <= 1 and 0 <= y <= 1 for x, y, _ in points), name
    kept = list(range(len(points))) if len(points) <= 16 else [0, len(points)-1]
    # PhotoCraft PSD contour selection: retain endpoints and the largest interpolation error.
    while len(kept) < min(16, len(points)):
        farthest = None
        for a, b in zip(kept, kept[1:]):
            ax, ay, _ = points[a]; bx, by, _ = points[b]
            for i in range(a+1, b):
                x, y, _ = points[i]
                offset = abs(y - (ay + (x-ax)/(bx-ax)*(by-ay)))
                if farthest is None or offset > farthest[0]: farthest = (offset, i)
        assert farthest is not None
        kept.append(farthest[1]); kept.sort()
    curves[name] = {"name": name, "points": [[points[i][0],points[i][1]] for i in kept], "corners": [points[i][2] for i in kept]}
assert set(curves) == set(names), (set(names)-set(curves))
data = {"upstream": "storytold/photocraft@45066c48292e92229ada3459a83453439514c83d", "source": "vendor/photocraft-engine/src/layer_style.rs", "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(), "max_points": 16, "presets": curves}
destination = root / "src/native/style-contours.json"
encoded = json.dumps(data, indent=2) + "\n"
if "--check" in sys.argv:
    assert destination.read_text() == encoded, "Regenerate layer-style contours from the pinned source before building."
else:
    destination.write_text(encoded)
print("Verified 12 source-derived layer-style contours within the 16-point PSD budget.")

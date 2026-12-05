"""Inspect actual print paths and render synthetic PDFs with independent PDFium."""
import json, sys
from pypdf import PdfReader
import pypdfium2
reader = PdfReader(sys.argv[1])
def paths(stream, resources, depth=0):
    if depth > 32:
        raise RuntimeError("Keep synthetic PDF forms within thirty-two levels.")
    from pypdf.generic import ContentStream
    count = sum(operator in (b"m", b"l", b"c", b"v", b"y", b"h") for _, operator in ContentStream(stream, reader).operations) if stream is not None else 0
    for form in resources.get("/XObject", {}).get_object().values() if "/XObject" in resources else []:
        form = form.get_object()
        if form.get("/Subtype") == "/Form":
            count += paths(form, form.get("/Resources", resources), depth + 1)
    return count
def image_nodes(resources, depth=0, seen=None):
    if depth > 32:
        raise RuntimeError("Keep synthetic PDF mask resources within thirty-two levels.")
    seen = set() if seen is None else seen
    resources = resources.get_object()
    identity = id(resources)
    if identity in seen:
        return 0
    seen.add(identity)
    count = 0
    for value in resources["/XObject"].get_object().values() if "/XObject" in resources else []:
        node = value.get_object()
        if node.get("/Subtype") == "/Image":
            count += 1
        elif node.get("/Subtype") == "/Form":
            count += image_nodes(node.get("/Resources", resources), depth + 1, seen)
    for value in resources["/Pattern"].get_object().values() if "/Pattern" in resources else []:
        pattern = value.get_object()
        if "/Resources" in pattern:
            count += image_nodes(pattern["/Resources"], depth + 1, seen)
    for value in resources["/ExtGState"].get_object().values() if "/ExtGState" in resources else []:
        mask = value.get_object().get("/SMask")
        mask = mask.get_object() if mask is not None else None
        if isinstance(mask, dict) and "/G" in mask:
            group = mask["/G"].get_object()
            count += image_nodes(group.get("/Resources", resources), depth + 1, seen)
    return count
pages = []
document = pypdfium2.PdfDocument(sys.argv[1])
try:
    for index, page in enumerate(reader.pages):
        native = document[index]
        try:
            bitmap = native.render(scale=96/72)
            try:
                raster = sys.argv[2] + "-page" + str(index) + ".png"
                bitmap.to_pil().convert("RGBA").save(raster)
            finally:
                bitmap.close()
        finally:
            native.close()
        pages.append({"width": float(page.mediabox.width), "height": float(page.mediabox.height), "trim": [float(v) for v in page.trimbox], "bleed": [float(v) for v in page.bleedbox], "text": page.extract_text(), "images": len(page.images), "imageNodes": image_nodes(page["/Resources"]), "pathOps": paths(page.get_contents(), page["/Resources"]), "links": [str(a.get_object().get("/A", {}).get("/URI", "")) for a in page.get("/Annots", [])], "raster": raster})
finally:
    document.close()
intents = reader.trailer["/Root"].get("/OutputIntents")
print(json.dumps({"pages": pages, "outputIntents": len(intents.get_object()) if intents is not None else 0}))

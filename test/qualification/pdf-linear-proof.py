"""Focused independent vector-gradient proof. Run in the pinned PDFium or MuPDF development environment."""
import json, sys
file, output, renderer = sys.argv[1:]
if renderer == "mupdf":
    import fitz
    with fitz.open(file) as doc:
        page = doc[0]
        image = page.get_pixmap(matrix=fitz.Matrix(96 / 72, 96 / 72), colorspace=fitz.csRGB, alpha=False)
        image.save(output)
        print(json.dumps({"renderer": fitz.VersionBind, "images": len(page.get_images()), "pages": len(doc)}))
elif renderer == "pdfium":
    import pypdfium2
    from pypdf import PdfReader
    from pypdf.generic import IndirectObject, DictionaryObject
    import hashlib
    reader = PdfReader(file)
    with pypdfium2.PdfDocument(file) as doc:
        page = doc[0]
        try:
            bitmap = page.render(scale=96 / 72)
            try:
                bitmap.to_pil().convert("RGB").save(output)
            finally:
                bitmap.close()
        finally:
            page.close()
    profiles = set()
    for generation, entries in reader.xref.items():
        for number in entries:
            if not number:
                continue
            obj = IndirectObject(number, generation, reader).get_object()
            if isinstance(obj, DictionaryObject) and obj.get("/N") == 3 and hasattr(obj, "get_data"):
                data = obj.get_data()
                if len(data) >= 128 and data[36:40] == b"acsp":
                    profiles.add(hashlib.sha256(data).hexdigest())
    print(json.dumps({"renderer": "PDFium", "rgbProfiles": sorted(profiles), "images": len(reader.pages[0].images), "pages": len(reader.pages), "outputIntents": len(reader.trailer["/Root"]["/OutputIntents"].get_object()) if "/OutputIntents" in reader.trailer["/Root"] else 0}))
else:
    raise ValueError("Choose pdfium or mupdf; never skip an independent renderer.")

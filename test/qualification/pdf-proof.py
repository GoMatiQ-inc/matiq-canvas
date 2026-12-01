"""Independent development proof: PDF structure/text via pypdf; raster via PDFium."""
import json,sys
from pypdf import PdfReader
import pypdfium2
file=sys.argv[1]
reader=PdfReader(file)
pages=[]
document=pypdfium2.PdfDocument(file)
try:
 for index,page in enumerate(reader.pages):
  native=document[index]
  try:
   bitmap=native.render(scale=96/72)
   try:
    image=bitmap.to_pil().convert("RGB")
    probes={key:list(image.getpixel((int(image.width*x),int(image.height*y)))) for key,x,y in [("topLeft",.1,.1),("center",.5,.5),("bottomRight",.9,.9),("rightCenter",.75,.5)]}
   finally:bitmap.close()
  finally:native.close()
  pages.append({"width":float(page.mediabox.width),"height":float(page.mediabox.height),"trim":[float(v) for v in page.trimbox],"bleed":[float(v) for v in page.bleedbox],"text":page.extract_text(),"images":len(page.images),"links":[str(a.get_object().get("/A",{}).get("/URI","")) for a in page.get("/Annots",[])],"probes":probes,"size":[image.width,image.height]})
finally:document.close()
print(json.dumps({"pages":pages,"outputIntents":len(reader.trailer["/Root"]["/OutputIntents"].get_object()) if "/OutputIntents" in reader.trailer["/Root"] else 0}))

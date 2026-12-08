export async function deliverNativeFiles(files,bridge){
 for(const file of files){
  const bytes=new Uint8Array(await file.blob.arrayBuffer());
  let encoded='';for(let offset=0;offset<bytes.length;offset+=32768)encoded+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
  const result=await bridge.request('export-file',{name:file.filename,base64:btoa(encoded)});
  if(result?.canceled)throw new DOMException('Export canceled. Your document remains open.','AbortError');
  if(!result?.saved)throw Error('The host did not confirm the export save. Keep the document open and retry.');
 }
}

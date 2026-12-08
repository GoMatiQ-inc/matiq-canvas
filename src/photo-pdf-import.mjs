export function pdfImportOptions(value={dpi:300,pages:[1,1]}){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['dpi','pages'].includes(k)))throw Error('Choose PDF resolution and an inclusive page range.');
 const {dpi,pages}=value;
 if(typeof dpi!=='number'||!Number.isFinite(dpi)||dpi<12||dpi>600)throw Error('Set PDF resolution between 12 and 600 DPI.');
 if(!Array.isArray(pages)||pages.length!==2||pages.some(n=>!Number.isSafeInteger(n)||n<1||n>100000)||pages[1]<pages[0]||pages[1]-pages[0]>=16)throw Error('Choose one to sixteen PDF pages using an inclusive range from 1 to 100000.');
 return {dpi,pages:[...pages]};
}
export function pdfImportMetadata(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='actualDpi,dpi,pages')throw Error('Restore the retained PDF page and resolution metadata.');
 const options=pdfImportOptions({dpi:value.dpi,pages:value.pages});
 if(typeof value.actualDpi!=='number'||!Number.isFinite(value.actualDpi)||value.actualDpi<=0||value.actualDpi>Math.fround(value.dpi))throw Error('Restore the actual bounded PDF render resolution.');
 return {...options,actualDpi:value.actualDpi};
}

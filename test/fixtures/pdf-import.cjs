function twoPagePdf(){
 const streams=['1 0 0 rg 0 0 72 36 re f','0 1 0 rg 0 0 36 72 re f'],objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 36] /Resources << >> /Contents 4 0 R >>','<< /Length '+streams[0].length+' >>\nstream\n'+streams[0]+'\nendstream','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 36 72] /Resources << >> /Contents 6 0 R >>','<< /Length '+streams[1].length+' >>\nstream\n'+streams[1]+'\nendstream'];
 let out='%PDF-1.4\n',offsets=[0];for(const [i,body]of objects.entries()){offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+body+'\nendobj\n';}const xref=Buffer.byteLength(out);out+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return Buffer.from(out);
}
module.exports={twoPagePdf};

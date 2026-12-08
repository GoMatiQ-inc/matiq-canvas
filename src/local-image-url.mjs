export function localImageUrl(source,base){
 if(typeof source!=='string'||!source)throw Error('Choose an embedded or local image source.');
 if(source.startsWith('data:image/'))return source;
 const url=new URL(source,base),page=new URL(base);
 if(url.protocol==='file:'){if(/%2f|%5c|%00/i.test(url.pathname)||page.protocol!=='file:'||!url.href.startsWith(new URL('./catalog/',page).href))throw Error('Import this image from your device; direct filesystem image URLs are not accepted.');}
 else if(!['http:','https:','blob:'].includes(url.protocol)||url.origin!==page.origin)throw Error('Canvas only opens embedded or local bundled images. Import the file from your device.');
 return url.href;
}

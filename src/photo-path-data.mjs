export function validateNativePath(path){
 if(!path||!Array.isArray(path.subpaths)||path.subpaths.length>10000)throw Error('Restore the native path Bézier subpaths.');
 let count=0;const point=p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=1000000);
 for(const sub of path.subpaths){if(!sub||!Array.isArray(sub.knots)||(count+=sub.knots.length)>10000||sub.closed!==undefined&&typeof sub.closed!=='boolean'||sub.op!==undefined&&!['combine','subtract','intersect','exclude','join'].includes(sub.op))throw Error('Keep native paths within 10000 valid knots and listed path operations.');for(const k of sub.knots){if(Array.isArray(k)){if(!point(k))throw Error('Use finite native path coordinates.');}else if(!k||!point(k.anchor)||['in','out'].some(key=>k[key]!==undefined&&!point(k[key]))||k.smooth!==undefined&&typeof k.smooth!=='boolean')throw Error('Use finite native path anchors and control handles.');}}
 if(path.fillRule!==undefined&&!['evenodd','nonzero'].includes(path.fillRule)||path.inverted!==undefined&&typeof path.inverted!=='boolean')throw Error('Choose an explicit native path fill rule and inversion state.');
 return path;
}

export function nativePathD(path){
 validateNativePath(path);return path.subpaths.map(sub=>{if(!sub.knots.length)return '';const closed=sub.closed??true,point=k=>Array.isArray(k)?k:k.anchor,first=point(sub.knots[0]);let d='M'+first.join(' ');
 for(let i=1;i<sub.knots.length+(closed?1:0);i++){const previous=sub.knots[(i-1)%sub.knots.length],next=sub.knots[i%sub.knots.length],from=point(previous),to=point(next),out=previous.out||from,into=next.in||to;d+='C'+out.join(' ')+' '+into.join(' ')+' '+to.join(' ');}return d+(closed?'Z':'');}).join(' ');
}
export function nativeAnchors(path){
 validateNativePath(path);return path.subpaths.flatMap((s,subpath)=>s.knots.map((k,knot)=>({subpath,knot,point:Array.isArray(k)?k:k.anchor})));
}
export function nearestNativeAnchor(path,point){
 const anchors=nativeAnchors(path);if(!anchors.length)throw Error('Choose a path containing anchors.');return anchors.reduce((a,b)=>Math.hypot(a.point[0]-point.x,a.point[1]-point.y)<Math.hypot(b.point[0]-point.x,b.point[1]-point.y)?a:b);
}

import {FabricObject,Group} from 'fabric';

// Fabric 7.2 disables a group's cache for offset child shadows, even when its
// clip path requires cache dimensions and a parentClipPaths context.
const patched=Symbol.for('com.matiq.canvas.group-clip-cache');
const prototype=Group.prototype as Group & {[patched]?:boolean};
if(!prototype[patched]){
 const shouldCache=prototype.shouldCache;
 prototype.shouldCache=function(){
  return this.clipPath?FabricObject.prototype.shouldCache.call(this):shouldCache.call(this);
 };
 prototype[patched]=true;
}

import {photoLayers} from './photo-layer-order.mjs';
import {retainedImportedLayers,retainedPixelAnchor} from './photo-imported-layers.mjs';
export const placementKey=anchor=>anchor.kind+':'+(anchor.id??'')+':'+(anchor.position||'above');
// Top-to-bottom order, retaining native groups and the Photo layers placed beside them.
export function photoPlacementStack(image){
 const native=retainedImportedLayers(image),nodes=new Map(native.map(layer=>['native:'+layer.id,{key:'native:'+layer.id,kind:'native',native:true,type:layer.kind,parent:layer.parent===null||layer.parent===undefined?null:'native:'+layer.parent,children:[]} ])),roots=[],tops=new Map();
 for(const node of nodes.values()){const list=node.parent===null?roots:nodes.get(node.parent)?.children;if(!list)throw Error('Restore the imported layer parents before arranging this image.');list.push(node);}
 for(const {kind,layer,key}of photoLayers(image)){
  const anchor=kind==='pixel'?retainedPixelAnchor(image,layer):null,node={key,kind,parent:null,children:[]};let list=roots,index=0;
  if(anchor){
   const previous=tops.get(placementKey(anchor)),target=previous||nodes.get(anchor.kind+':'+anchor.id),position=previous?'above':anchor.position||'above';
   if(anchor.kind==='root'&&!previous){const bottom=roots.findLastIndex(item=>item.native);index=bottom<0?roots.length:bottom;}
   else{if(!target)throw Error('Restore the retained placement anchor before arranging this image.');if(position==='into'){if(target.type!=='Group')throw Error('Choose an imported group for retained inside placement.');node.parent=target.key;list=target.children;index=0;}
    else{node.parent=target.parent;list=node.parent===null?roots:nodes.get(node.parent)?.children;if(!list)throw Error('Restore the retained placement parent.');index=list.indexOf(target)+(position==='below'?1:0);}
   }tops.set(placementKey(anchor),node);
  }
  list.splice(index,0,node);nodes.set(key,node);
 }
 const result=[],visit=(list,depth)=>{for(const node of list){result.push({key:node.key,kind:node.kind,depth});visit(node.children,depth+1);}};visit(roots,0);
 if(result.length!==nodes.size)throw Error('Restore acyclic imported parents before arranging this image.');return result;
}

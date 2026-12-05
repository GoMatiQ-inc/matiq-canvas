import {ActiveSelection,Rect,Point,util,controlsUtils} from 'fabric';

// Keep control-only geometry out of the document and reuse Fabric's anchored handlers.
export function attachNativeControls(canvas){
 const bindings=new Map();let regions=new Map();
 const properties=['angle','scaleX','scaleY','skewX','skewY','flipX','flipY','originX','originY','padding','cornerSize','touchCornerSize','borderScaleFactor','hasControls','hasBorders','borderColor','borderDashArray','cornerColor','cornerStrokeColor','cornerDashArray','transparentCorners','cornerStyle','borderOpacityWhenMoving','isMoving','lockScalingX','lockScalingY','lockScalingFlip','lockSkewingX','lockSkewingY','lockRotation','centeredScaling','centeredRotation','minScaleLimit','snapAngle','snapThreshold'];
 function visual(object,bounds,controls,events=[]){
  const inverse=util.invertTransform(object.calcTransformMatrix()),corners=[[bounds[0],bounds[1]],[bounds[2],bounds[1]],[bounds[2],bounds[3]],[bounds[0],bounds[3]]].map(([x,y])=>new Point(x,y).transform(inverse));
  if(object.getObjects)corners.push(new Point(-object.width/2,-object.height/2),new Point(object.width/2,object.height/2));
  const left=Math.min(...corners.map(p=>p.x)),top=Math.min(...corners.map(p=>p.y)),width=Math.max(...corners.map(p=>p.x))-left,height=Math.max(...corners.map(p=>p.y))-top,center=new Point(left+width/2,top+height/2);
  const proxy=new Rect({width,height,strokeWidth:0,...Object.fromEntries(properties.map(key=>[key,object[key]]))});
  proxy.controls=controls;proxy._controlsVisibility=object._controlsVisibility;proxy.group=object.group;proxy.parent=object.parent;
  proxy.canvas=Object.create(canvas);proxy.canvas.fire=(name,payload)=>events.push([canvas,name,payload]);proxy.fire=(name,payload)=>{events.push([object,name,payload]);return proxy;};
  proxy.setPositionByOrigin(center.transform(object.calcOwnMatrix()),'center','center');
  return {proxy,center,width,height};
 }
 function restore(){
  for(const [object,b]of bindings){for(const key of ['calcOCoords','_renderControls','controls'])if(object[key]===b.installed[key]){if(b.own[key])object[key]=b.original[key];else delete object[key];}object.setCoords();}
  bindings.clear();
 }
 function sync(){
   restore();
   const targets=new Map(regions),active=canvas.getActiveObject?.();
   if(active instanceof ActiveSelection){
    const native=active.getObjects().flatMap(object=>regions.has(object)?[regions.get(object)]:[]);
    if(native.length){const b=active.getBoundingRect();targets.set(active,[Math.min(b.left,...native.map(b=>b[0])),Math.min(b.top,...native.map(b=>b[1])),Math.max(b.left+b.width,...native.map(b=>b[2])),Math.max(b.top+b.height,...native.map(b=>b[3]))]);}
   }
   for(const [object,bounds]of targets){
    if(typeof object.calcOCoords!=='function'||typeof object._renderControls!=='function')continue;
    const original={calcOCoords:object.calcOCoords,_renderControls:object._renderControls,controls:object.controls},own=Object.fromEntries(Object.keys(original).map(key=>[key,Object.hasOwn(object,key)]));
    const usable=()=>!object.isEditing&&object.group===object.parent;
    const installed={
     calcOCoords(){return usable()?visual(object,bounds,installed.controls).proxy.calcOCoords():original.calcOCoords.call(this);},
     _renderControls(ctx,style){if(!usable())return original._renderControls.call(this,ctx,style);const {proxy}=visual(object,bounds,installed.controls);proxy.oCoords=object.oCoords;proxy._renderControls(ctx,style);},
     controls:Object.fromEntries(Object.entries(original.controls).map(([key,control])=>{
      const base=Object.create(control);
      if(control.actionName==='resizing'){
       base.actionHandler=(e,t,x,y)=>object.path?controlsUtils.scalingXOrSkewingY(e,t,x,y):e[canvas.altActionKey]?controlsUtils.skewHandlerY(e,t,x,y):control.actionHandler.call(control,e,t,x,y);
       base.getActionName=e=>object.path?controlsUtils.scaleOrSkewActionName(e,base,object):e[canvas.altActionKey]?'skewY':'resizing';
      }
      const copy=Object.create(base);
      if(['ml','mr','mt','mb'].includes(key))copy.visible=true;
      copy.getActionHandler=function(event,target){
       const handler=base.getActionHandler(event,target,base);if(!handler||!usable())return handler;
       let gesture;
       return (e,transform,x,y)=>{
        if(!gesture){const events=[],v=visual(object,bounds,original.controls,events),p=v.proxy;gesture={...v,events,logicalWidth:object.width,logicalHeight:object.height,transform:{...transform,target:p,width:p.width,height:p.height,offsetX:transform.ex-p.left,offsetY:transform.ey-p.top,original:{...transform.original,left:p.left,top:p.top,width:p.width,height:p.height}}};}
        const g=gesture,p=g.proxy,t=g.transform;t.shiftKey=transform.shiftKey;t.altKey=transform.altKey;g.events.length=0;
        const changed=handler.call(base,e,t,x,y);if(!changed)return false;
        const width=g.logicalWidth*p.width/g.width,height=g.logicalHeight*p.height/g.height;
        object.set({scaleX:p.scaleX,scaleY:p.scaleY,skewX:p.skewX,skewY:p.skewY,flipX:p.flipX,flipY:p.flipY,angle:p.angle,...(p.width!==g.width?{width}:{}),...(p.height!==g.height?{height}:{})});
        object.setPositionByOrigin(new Point(-g.center.x*p.width/g.width,-g.center.y*p.height/g.height).transform(p.calcOwnMatrix()),'center','center');
        for(const field of ['originX','originY','signX','signY'])if(t[field]!==undefined)transform[field]=t[field];
        object.setCoords();
        for(const [emitter,name,payload]of g.events)emitter.fire(name,{...payload,transform,target:object});
        return true;
       };
      };
      return [key,copy];
     }))
    };
    Object.assign(object,installed);bindings.set(object,{original,own,installed});object.setCoords();
   }
   canvas.requestRenderAll?.();
 }
 const off=['selection:created','selection:updated','selection:cleared'].map(event=>canvas.on?.(event,sync)).filter(fn=>typeof fn==='function');
 return {
  clear(){regions.clear();restore();},
  set(next){regions=new Map(next);sync();},
  dispose(){for(const stop of off)stop();regions.clear();restore();}
 };
}

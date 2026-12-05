import {photoLayerBlendModes} from './photo-layer-blends.mjs';
export const styleKinds=['drop shadow','inner shadow','outer glow','inner glow','bevel and emboss','stroke','color overlay','gradient overlay','pattern overlay','satin'];
export const styleContours=['Linear','Cone','Cone - Inverted','Cove - Deep','Cove - Shallow','Gaussian','Half Round','Ring','Ring - Double','Rolling Slope - Descending','Rounded Steps','Sawtooth 1'];
const n=(id,label,value,min,max)=>({id,label,value,min,max,type:'number'}),c=(id,label,value,values)=>({id,label,value,values,type:'select'}),b=(id,label,value=false)=>({id,label,value,type:'checkbox'}),paint=(id,label,value)=>({id,label,value,type:'color'});
export function layerStyleFields(effect='drop shadow',color='#243d2d',settings={}){
 const gradient=effect==='gradient overlay'||effect==='stroke'&&settings.strokeFill==='gradient',custom=gradient&&(settings.gradientMode==='custom stops'||settings.gradientMode===undefined&&settings.stops);
 const blend=photoLayerBlendModes.map(([,label])=>label),light=[n('angle','Light angle',120,-180,180),n('distance','Distance',8,0,500)],contour=[c('contour','Contour','Linear',[...styleContours,'Custom']),b('antiAlias','Contour anti-alias',effect==='satin')];
 const common=[c('effect','Effect',effect,styleKinds),...(effect==='bevel and emboss'?[]:[n('opacity','Effect opacity',75,0,100),c('blend','Effect blend',['drop shadow','inner shadow','satin'].includes(effect)?'Multiply':['outer glow','inner glow'].includes(effect)?'Screen':'Normal',blend)]),...(['color overlay','gradient overlay','pattern overlay'].includes(effect)?[]:[n('size','Effect size',12,0,250)]),...(['bevel and emboss','pattern overlay'].includes(effect)||custom?[]:[paint('paintColor','Effect color',color)])];
 const gradientFields=[c('gradientMode','Gradient colors',settings.stops?'custom stops':'two colors',['two colors','custom stops']),...(custom?[]:[paint('toColor','Gradient end color','#ffffff')]),c('gradientStyle','Gradient style','linear',['linear','radial','angle','reflected','diamond']),n('angle','Gradient angle',120,-180,180),n('scale','Gradient scale (%)',100,10,150),b('reverse','Reverse gradient')];
 const fields={
 'drop shadow':[...light,n('spread','Spread',0,0,100),...contour,n('noise','Effect noise',0,0,100),b('knocksOut','Layer knocks out shadow',true)],
 'inner shadow':[...light,n('choke','Choke',0,0,100),...contour,n('noise','Effect noise',0,0,100)],
 'outer glow':[c('technique','Glow technique','softer',['softer','precise']),n('spread','Spread',0,0,100),n('range','Glow range',50,1,100),...contour,n('noise','Effect noise',0,0,100)],
 'inner glow':[c('technique','Glow technique','softer',['softer','precise']),c('source','Glow source','edge',['edge','center']),n('choke','Choke',0,0,100),n('range','Glow range',50,1,100),...contour,n('noise','Effect noise',0,0,100)],
 stroke:[c('position','Stroke position','inside',['outside','inside','center']),b('overprint','Overprint'),c('strokeFill','Stroke fill','solid',['solid','gradient']),...(gradient?gradientFields:[])],
 'color overlay':[],
 'gradient overlay':gradientFields,
 'pattern overlay':[c('pattern','Overlay pattern','checker',['checker','stripes','dots','custom']),n('scale','Pattern scale (%)',100,1,1000),n('angle','Pattern angle',120,-180,180),n('phaseX','Pattern phase X',0,-100000,100000),n('phaseY','Pattern phase Y',0,-100000,100000),b('link','Link pattern to layer',true)],
 satin:[...light,...contour,b('invert','Invert satin',true)],
 'bevel and emboss':[c('bevelStyle','Bevel style','inner',['inner','outer','emboss','pillow','stroke']),c('technique','Bevel technique','smooth',['smooth','chiselHard','chiselSoft']),n('depth','Bevel depth (%)',100,0,1000),c('direction','Bevel direction','up',['up','down']),n('soften','Soften',0,0,250),n('angle','Light angle',120,-180,180),n('altitude','Light altitude',30,0,90),c('glossContour','Gloss contour','Linear',[...styleContours,'Custom']),b('glossAntiAlias','Gloss anti-alias'),c('highlightBlend','Highlight blend','Screen',blend),paint('highlightColor','Highlight color','#ffffff'),n('highlightOpacity','Highlight opacity',75,0,100),c('shadowBlend','Shadow blend','Multiply',blend),paint('shadowColor','Shadow color','#000000'),n('shadowOpacity','Shadow opacity',75,0,100)]
 };
 return [...common,...(fields[effect]||[])];
}

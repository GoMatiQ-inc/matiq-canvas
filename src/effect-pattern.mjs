import {patternFileChoices} from './pattern-file-choices.mjs';
import {el,button} from './ui.mjs';
export function effectPatternControls(root,values,{simulated=false,label='effect'}={}){
 const pane=el('section');pane.style.gridColumn='1/-1';root.append(pane);const name=el('p'),image=el('img');image.alt='Chosen '+label+' pattern tile';image.style.cssText='max-width:100%;max-height:160px;object-fit:contain';
 const alive=()=>pane.isConnected&&pane.closest('dialog')?.open,draw=()=>{name.textContent=values.patternName||'No custom pattern chosen';image.hidden=!values.patternSource;if(values.patternSource)image.src=values.patternSource;};
 if(simulated){pane.append(el('p','Custom pattern import is simulated in this prototype. Production uses a local PNG tile or PAT library.'));return ()=>{throw Error('Use the production desktop renderer to choose a local custom pattern.');};}
 const catalog=el('div');let catalogPending=()=>false;
 let choosing=false;const choose=button('Choose pattern tile',async()=>{choosing=true;choose.disabled=true;try{const selected=await window.tool.request('photo',{action:'import-pattern-tile'});if(!alive()||selected.canceled)return;catalogPending=await patternFileChoices(catalog,selected,tile=>{values.patternSource=tile.source;values.patternName=tile.name;draw();},{label,alive});}finally{choosing=false;choose.disabled=false;}});
 pane.append(el('p','Choose a PNG tile or a PAT library up to sixteen tiles. Pick one tile explicitly; its transparency and supported integer precision stay with the project.'),choose,catalog,name,image);draw();
 return ()=>{if(!alive()||choosing||catalogPending())throw Error('Finish choosing the pattern tile before applying.');if(!values.patternSource)throw Error('Choose a local pattern tile before applying.');};
}

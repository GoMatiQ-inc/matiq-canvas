import {el,button} from './ui.mjs';
export function effectPatternControls(root,values,{simulated=false,label='effect'}={}){
 const pane=el('section');pane.style.gridColumn='1/-1';root.append(pane);const name=el('p'),image=el('img');image.alt='Chosen '+label+' pattern tile';image.style.cssText='max-width:100%;max-height:160px;object-fit:contain';
 const alive=()=>pane.isConnected&&pane.closest('dialog')?.open,draw=()=>{name.textContent=values.patternName||'No custom pattern chosen';image.hidden=!values.patternSource;if(values.patternSource)image.src=values.patternSource;};
 if(simulated){pane.append(el('p','Custom pattern import is simulated in this prototype. Production uses a local PNG tile.'));return ()=>{throw Error('Use the production desktop renderer to choose a local custom pattern.');};}
 let choosing=false;const choose=button('Choose pattern tile',async()=>{choosing=true;choose.disabled=true;try{const selected=await window.tool.request('photo',{action:'import-pattern-tile'});if(!alive()||selected.canceled)return;values.patternSource=selected.source;values.patternName=selected.name;draw();}finally{choosing=false;choose.disabled=false;}});
 pane.append(el('p','Choose a local PNG tile up to one megapixel. Transparency and its color profile are retained; the tile stays with the project.'),choose,name,image);draw();
 return ()=>{if(!alive()||choosing)throw Error('Finish choosing the pattern tile before applying.');if(!values.patternSource)throw Error('Choose a local pattern tile before applying.');};
}

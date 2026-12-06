import {el,input} from './ui.mjs';
export async function patternFileChoices(root,result,choose,{label='Pattern',alive=()=>root.isConnected}={}){
 root.replaceChildren();if(!result.patterns){await choose(result);return ()=>false;}
 let pending=true;root.append(el('p','Choose a tile from this PAT library. '+result.profileAssumption));
 root.append(input(label+' pattern in file','',async value=>{if(!alive()||!value)return;const tile=result.patterns[Number(value)];if(!tile)throw Error('Choose a listed PAT tile.');await choose(tile);pending=false;},'select',[['','Choose a pattern…'],...result.patterns.map((tile,i)=>[String(i),tile.name+' · '+tile.width+' × '+tile.height+' · '+tile.depth+'-bit'])]));
 return ()=>pending;
}

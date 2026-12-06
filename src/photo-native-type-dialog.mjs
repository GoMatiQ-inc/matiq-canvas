import {nativeTypeDraft,nativeTypeChanges} from './photo-native-type.mjs';
import {$,el,button,input,message,openDialog,closeDialog,actions} from './ui.mjs';
export async function retainedText({read,current,preview,apply,editContents}){
 const root=openDialog('Edit retained text','Loading editable source text…'),heading=root.firstElementChild,owns=()=>$('#action-dialog').open&&root.firstElementChild===heading&&current();actions(root,button('Cancel',closeDialog));
 const info=await read();if(!owns()){message('Text editing canceled. Current edits remain unchanged.');return;}
 if(info.smart){root.append(el('p','Open smart-object contents to edit this transformed text.'));if(editContents)actions(root,button('Edit contents',()=>{closeDialog();return editContents();}));return;}
 const values=nativeTypeDraft(info),grid=el('div',undefined,'field-grid');root.replaceChildren(heading,el('p','Edit text while retaining unchanged character and paragraph styles, layout, transforms and masks.'));
 for(const warning of info.warnings||[])root.append(el('p',String(warning)));
 const text=input('Retained text',values.text,value=>values.text=value,'textarea');text.style.gridColumn='1/-1';text.querySelector('textarea').rows=8;grid.append(text,input('Text anti-aliasing',values.antialias,value=>values.antialias=value,'select',['none','sharp','crisp','strong','smooth'].map(v=>[v,v])));root.append(grid);
 const picture=el('img');picture.hidden=true;picture.style.maxWidth='100%';root.append(picture);let pending=false;
 const execute=async commit=>{if(pending)return;if(!owns())throw Error('The text target changed. Reopen Edit retained text.');const patch=nativeTypeChanges(info,values);if(!Object.keys(patch).length){if(commit)closeDialog();return;}pending=true;grid.inert=true;previewButton.disabled=true;applyButton.disabled=true;
  try{if(commit){await apply(patch);if($('#action-dialog').open&&root.firstElementChild===heading)closeDialog();}else{const result=await preview(patch);if(owns()){picture.src='data:'+result.mime+';base64,'+result.base64;picture.hidden=false;}}}finally{pending=false;grid.inert=false;previewButton.disabled=false;applyButton.disabled=false;}
 };
 const previewButton=button('Preview text',()=>execute(false)),applyButton=button('Apply text changes',()=>execute(true),'primary');actions(root,button('Cancel',closeDialog),previewButton,applyButton);
}

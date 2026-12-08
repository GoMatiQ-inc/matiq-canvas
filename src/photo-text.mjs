// Shared Photo controls and native replay contract; spacing remains in document pixels and em units.
export const photoTextAlignments=[['left','Left'],['center','Center'],['right','Right'],['justify','Justify, last line left'],['justifyCenter','Justify, last line centered'],['justifyRight','Justify, last line right'],['justifyAll','Justify all lines']];
export const photoTextDirections=[['auto','Automatic'],['ltr','Left to right'],['rtl','Right to left']];
export function photoTextLayout(layer){
 const layout=layer.textLayout??'point',align=layer.align??'left',direction=layer.direction??'auto',lineHeight=layer.lineHeight??1.2,tracking=layer.tracking??0;
 if(!['point','paragraph'].includes(layout))throw Error('Choose point or paragraph text layout.');
 if(!photoTextAlignments.some(([value])=>value===align))throw Error('Choose a listed text alignment.');
 if(layout==='point'&&align.startsWith('justify'))throw Error('Choose paragraph layout for justified text; choose left, center or right alignment before switching back to point text.');
 if(!photoTextDirections.some(([value])=>value===direction))throw Error('Choose automatic, left-to-right or right-to-left text direction.');
 if(typeof lineHeight!=='number'||!Number.isFinite(lineHeight)||lineHeight<.1||lineHeight>10)throw Error('Set text line height between 0.1 and 10 times the font size.');
 if(typeof tracking!=='number'||!Number.isFinite(tracking)||tracking< -1000||tracking>10000)throw Error('Set text tracking between -1000 and 10000 in 1/1000 em.');
 return {layout,align,direction,lineHeight,tracking};
}

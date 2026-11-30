import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {getSizePresets} from '@/lib/sizePresets';
import {EditorApp} from '@/editor/EditorApp';
import {useEditor} from '@/editor/context';
import {repository,bridge,createAdapter,templates,resolveSrc,removeAsset} from './local-adapter';
import {runExport,downloadFiles} from '@/editor/engine/export/exporter';
import {DEFAULT_EXPORT_OPTIONS} from '@/editor/engine/export/registry';
import {importLocalProject,exportLocalProject} from '@/lib/local/projectArchive';
import type {DoryDocument} from '@/types/document';
import type {EditorHandle} from '@/types/adapter';
import type {FontFamily} from '@/types/api';
import '@/styles/tokens.css';
import '@fontsource-variable/inter';
import './design.css';
import font0_400 from '@fontsource/anton/files/anton-latin-400-normal.woff2?url';
import font1_400 from '@fontsource/archivo/files/archivo-latin-400-normal.woff2?url';
import font1_500 from '@fontsource/archivo/files/archivo-latin-500-normal.woff2?url';
import font1_600 from '@fontsource/archivo/files/archivo-latin-600-normal.woff2?url';
import font1_700 from '@fontsource/archivo/files/archivo-latin-700-normal.woff2?url';
import font1_800 from '@fontsource/archivo/files/archivo-latin-800-normal.woff2?url';
import font2_400 from '@fontsource/crimson-text/files/crimson-text-latin-400-normal.woff2?url';
import font2_600 from '@fontsource/crimson-text/files/crimson-text-latin-600-normal.woff2?url';
import font2_700 from '@fontsource/crimson-text/files/crimson-text-latin-700-normal.woff2?url';
import font3_400 from '@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2?url';
import font4_400 from '@fontsource/josefin-sans/files/josefin-sans-latin-400-normal.woff2?url';
import font4_500 from '@fontsource/josefin-sans/files/josefin-sans-latin-500-normal.woff2?url';
import font4_600 from '@fontsource/josefin-sans/files/josefin-sans-latin-600-normal.woff2?url';
import font4_700 from '@fontsource/josefin-sans/files/josefin-sans-latin-700-normal.woff2?url';
import font5_400 from '@fontsource/manrope/files/manrope-latin-400-normal.woff2?url';
import font5_500 from '@fontsource/manrope/files/manrope-latin-500-normal.woff2?url';
import font5_600 from '@fontsource/manrope/files/manrope-latin-600-normal.woff2?url';
import font5_700 from '@fontsource/manrope/files/manrope-latin-700-normal.woff2?url';
import font5_800 from '@fontsource/manrope/files/manrope-latin-800-normal.woff2?url';
import font6_400 from '@fontsource/oswald/files/oswald-latin-400-normal.woff2?url';
import font6_500 from '@fontsource/oswald/files/oswald-latin-500-normal.woff2?url';
import font6_600 from '@fontsource/oswald/files/oswald-latin-600-normal.woff2?url';
import font6_700 from '@fontsource/oswald/files/oswald-latin-700-normal.woff2?url';
import font7_400 from '@fontsource/pinyon-script/files/pinyon-script-latin-400-normal.woff2?url';
import font8_400 from '@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2?url';
import font8_500 from '@fontsource/playfair-display/files/playfair-display-latin-500-normal.woff2?url';
import font8_600 from '@fontsource/playfair-display/files/playfair-display-latin-600-normal.woff2?url';
import font8_700 from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2?url';
import font8_800 from '@fontsource/playfair-display/files/playfair-display-latin-800-normal.woff2?url';
import font9_400 from '@fontsource/poppins/files/poppins-latin-400-normal.woff2?url';
import font9_500 from '@fontsource/poppins/files/poppins-latin-500-normal.woff2?url';
import font9_600 from '@fontsource/poppins/files/poppins-latin-600-normal.woff2?url';
import font9_700 from '@fontsource/poppins/files/poppins-latin-700-normal.woff2?url';
import font9_800 from '@fontsource/poppins/files/poppins-latin-800-normal.woff2?url';
import sourceSans from '../node_modules/@matiq-solutions/shell/assets/source-sans.woff2?url';
import sourceSerif from '../node_modules/@matiq-solutions/shell/assets/source-serif.woff2?url';
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';
const fonts:FontFamily[]=[{id:'font-anton',family:"Anton",category:'sans-serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:2,variants:[{weight:400,style:'normal',url:new URL(font0_400,import.meta.url).href}]},{id:'font-archivo',family:"Archivo",category:'sans-serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:3,variants:[{weight:400,style:'normal',url:new URL(font1_400,import.meta.url).href},{weight:500,style:'normal',url:new URL(font1_500,import.meta.url).href},{weight:600,style:'normal',url:new URL(font1_600,import.meta.url).href},{weight:700,style:'normal',url:new URL(font1_700,import.meta.url).href},{weight:800,style:'normal',url:new URL(font1_800,import.meta.url).href}]},{id:'font-crimson-text',family:"Crimson Text",category:'serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:4,variants:[{weight:400,style:'normal',url:new URL(font2_400,import.meta.url).href},{weight:600,style:'normal',url:new URL(font2_600,import.meta.url).href},{weight:700,style:'normal',url:new URL(font2_700,import.meta.url).href}]},{id:'font-great-vibes',family:"Great Vibes",category:'sans-serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:5,variants:[{weight:400,style:'normal',url:new URL(font3_400,import.meta.url).href}]},{id:'font-josefin-sans',family:"Josefin Sans",category:'sans-serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:6,variants:[{weight:400,style:'normal',url:new URL(font4_400,import.meta.url).href},{weight:500,style:'normal',url:new URL(font4_500,import.meta.url).href},{weight:600,style:'normal',url:new URL(font4_600,import.meta.url).href},{weight:700,style:'normal',url:new URL(font4_700,import.meta.url).href}]},{id:'font-manrope',family:"Manrope",category:'sans-serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:7,variants:[{weight:400,style:'normal',url:new URL(font5_400,import.meta.url).href},{weight:500,style:'normal',url:new URL(font5_500,import.meta.url).href},{weight:600,style:'normal',url:new URL(font5_600,import.meta.url).href},{weight:700,style:'normal',url:new URL(font5_700,import.meta.url).href},{weight:800,style:'normal',url:new URL(font5_800,import.meta.url).href}]},{id:'font-oswald',family:"Oswald",category:'sans-serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:8,variants:[{weight:400,style:'normal',url:new URL(font6_400,import.meta.url).href},{weight:500,style:'normal',url:new URL(font6_500,import.meta.url).href},{weight:600,style:'normal',url:new URL(font6_600,import.meta.url).href},{weight:700,style:'normal',url:new URL(font6_700,import.meta.url).href}]},{id:'font-pinyon-script',family:"Pinyon Script",category:'sans-serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:9,variants:[{weight:400,style:'normal',url:new URL(font7_400,import.meta.url).href}]},{id:'font-playfair-display',family:"Playfair Display",category:'serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:10,variants:[{weight:400,style:'normal',url:new URL(font8_400,import.meta.url).href},{weight:500,style:'normal',url:new URL(font8_500,import.meta.url).href},{weight:600,style:'normal',url:new URL(font8_600,import.meta.url).href},{weight:700,style:'normal',url:new URL(font8_700,import.meta.url).href},{weight:800,style:'normal',url:new URL(font8_800,import.meta.url).href}]},{id:'font-poppins',family:"Poppins",category:'sans-serif',scripts:['latin'],is_variable:false,is_user_font:false,popularity:11,variants:[{weight:400,style:'normal',url:new URL(font9_400,import.meta.url).href},{weight:500,style:'normal',url:new URL(font9_500,import.meta.url).href},{weight:600,style:'normal',url:new URL(font9_600,import.meta.url).href},{weight:700,style:'normal',url:new URL(font9_700,import.meta.url).href},{weight:800,style:'normal',url:new URL(font9_800,import.meta.url).href}]},{id:'font-inter',family:'Inter',category:'sans-serif',scripts:['latin'],is_variable:true,is_user_font:false,popularity:1,variants:[{weight:400,style:'normal',url:new URL(inter,import.meta.url).href},{weight:700,style:'normal',url:new URL(inter,import.meta.url).href}]}];
for(const [family,file,category] of [['Source Sans 3',sourceSans,'sans-serif'],['Source Serif 4',sourceSerif,'serif']] as const)fonts.push({id:family.toLowerCase().replaceAll(' ','-'),family,category,scripts:['latin'],is_variable:true,is_user_font:false,popularity:1,variants:[400,600,700].map(weight=>({weight,style:'normal',url:new URL(file,import.meta.url).href}))});
let engine:any=null,currentId=crypto.randomUUID();
const adapter=createAdapter(()=>currentId,fonts);
function Probe(){const ed=useEditor();useEffect(()=>{engine=ed;ed.patchUi({panelId:'templates'});return()=>{engine=null;};},[ed]);return null;}
function blank(width=1080,height=1080):DoryDocument{return {schemaVersion:1,width,height,unit:'px',pages:[{id:crypto.randomUUID(),name:'Page 1',width,height,background:{type:'solid',color:'#ffffff'},objects:[]}]};}
const status=(state:any)=>window.postMessage({type:'canvas-save-state',state},location.protocol==='file:'?'*':location.origin);
function App(){const [doc,setDoc]=useState<DoryDocument|null>(null),[meta,setMeta]=useState<any>(null),[error,setError]=useState('');const ref=useRef<EditorHandle>(null);
 async function saveCurrent(){await ref.current?.saveNow();if(ref.current?.isDirty()||engine?.state.save.status==='error')throw Error(engine?.state.save.message||'Could not save this design. Keep it open, restore storage and retry.');}

 useEffect(()=>{let gone=false;(async()=>{const old=await bridge.request('load');const rows=await repository.listDesigns();let found=rows[0]?await repository.getDesign(rows[0].id):null;if(!found){const all=await templates();const document=structuredClone(all.find(t=>t.slug==='modern-pitch-deck').document);found=await repository.createDesign({title:'Brand launch',document});}if(gone)return;currentId=found.id;setDoc(found.document);setMeta({id:found.id,title:found.title,mode:'account'});})().catch(e=>setError(e.message));return()=>{gone=true;};},[]);
 useEffect(()=>{if(!doc)return;const api={
 async create(title:string,width=1080,height=1080,templateSlug?:string){if(ref.current?.isDirty())await saveCurrent();const document=templateSlug?structuredClone((await templates()).find(t=>t.slug===templateSlug)?.document):blank(width,height);if(!document)throw Error('Choose an installed template.');const next=await repository.createDesign({title,document});currentId=next.id;setDoc(next.document);setMeta({id:next.id,title:next.title,mode:'account'});},
 async open(id:string){if(ref.current?.isDirty())await saveCurrent();const next=await repository.getDesign(id);if(!next)throw Error('That project is missing from local storage.');currentId=id;setDoc(next.document);setMeta({id:next.id,title:next.title,mode:'account'});},
 async createFromDocument(title:string,document:DoryDocument){if(ref.current?.isDirty())await saveCurrent();const next=await repository.createDesign({title,document:structuredClone(document)});currentId=next.id;setDoc(next.document);setMeta({id:next.id,title:next.title,mode:'account'});},
 async setSelectionColor(color:string){if(!engine?.selectedObjects().length)throw Error('Select an object in the editor first.');engine.style.setFill({type:'solid',color});},
 formats:()=>getSizePresets().presets.filter(p=>p.path[0]?.slug!=='video'&&!/(?:video|reel|shorts|tiktok)/i.test(p.id)),
 async createPreset(id:string){const p=getSizePresets().byId.get(id);if(!p)throw Error('Choose an available starting format.');const document=blank(p.width,p.height);document.unit=p.unit;await api.createFromDocument(p.label,document);},
 listProjects:()=>repository.listDesigns(),removeProject:async(id:string)=>{if(id===currentId)throw Error('Open another design before deleting the current project.');await repository.deleteDesign(id,{keepAssets:true});},templates,
 async listAssets(){return Promise.all((await repository.listAssets()).map(async asset=>({id:asset.id,name:asset.name,kind:'image',source:await resolveSrc('idb://'+asset.id)})));},
 importAsset:(file:File)=>adapter.uploadAsset(file),removeAsset,
 async importProject(file:File){if(ref.current?.isDirty())await saveCurrent();const next=await importLocalProject(file,repository);currentId=next.id;setDoc(next.document);setMeta({id:next.id,title:next.title,mode:'account'});},
 getTitle:()=>engine?.state.title||meta?.title||'Untitled design',
 async save(){await saveCurrent();},getDocument:()=>ref.current?.getDocument(),isDirty:()=>!!ref.current?.isDirty(),
 async export(format='png'){if(!engine)throw Error('Wait for the editor to finish loading.');const files=await runExport(engine,{formatId:format,pages:{kind:'all'},options:DEFAULT_EXPORT_OPTIONS});downloadFiles(files);return files.map(f=>({filename:f.filename,size:f.blob.size,type:f.blob.type}));},
 async backup(){await saveCurrent();const file=await exportLocalProject(currentId,repository);downloadFiles([{...file,filename:file.filename.replace(/\.doory$/i,'.mqcanvas')}]);},
 async applyBrand(brand:any,typographyOnly=false){if(!engine)throw Error('Open the design first.');const next=structuredClone(engine.getDocument());const apply=(objects:any[])=>{for(const n of objects){if(['textbox','itext','i-text','curvedtext'].includes(n.type)){const name=(n.name||'').toLowerCase(),role=name.includes('head')?'heading':name.includes('caption')?'caption':'body',style=brand.typography[role];if(style?.font)n.fontFamily=style.font;if(Number.isFinite(style?.size)&&style.size>0)n.fontSize=style.size;if(!typographyOnly&&brand.colors[0])n.fill=brand.colors[0].value;}if(Array.isArray(n.objects))apply(n.objects);}};for(const p of next.pages){if(!typographyOnly&&brand.colors[1])p.background={type:'solid',color:brand.colors[1].value};apply(p.objects);}engine.applyDocument(next,{label:(typographyOnly?'Apply typography: ':'Apply brand: ')+brand.name});},
 async insertLogo(logo:any,brand:any){if(logo.source){const response=await fetch(logo.source);const blob=await response.blob();await engine.insert.imageFiles([new File([blob],logo.name,{type:blob.type})]);}else await engine.insert.objects([{type:'textbox',id:crypto.randomUUID(),name:logo.name,left:80,top:80,width:650,fontSize:52,fontFamily:'Inter',text:logo.text,fill:brand.colors[0]?.value||'#202630'}],'Insert logo');},
 async insertFiles(files:File[]){await engine.insert.imageFiles(files);},
 engine:()=>engine,
 };(window as any).canvasDesign=api;window.postMessage({type:'canvas-design-ready'},location.protocol==='file:'?'*':location.origin);return()=>{delete (window as any).canvasDesign;};},[doc]);
 if(error)return <div role="alert" className="canvas-error"><h2>Canvas could not open local designs</h2><p>{error}</p><button onClick={()=>location.reload()}>Retry opening</button></div>;
 if(!doc||!meta)return <p>Opening local design workspace…</p>;
 return <><div className="canvas-credit"><span>Doory by Siam, creator and maintainer of Doory, <a href="https://github.com/shaongitbd/doory" target="_blank" rel="noreferrer">https://github.com/shaongitbd/doory</a></span><span>Files and processing stay on this device</span></div><div id="editor-mount"><EditorApp ref={ref} document={doc} meta={meta} adapter={adapter} onTitleChange={title=>setMeta((m:any)=>({...m,title}))} onSaveStateChange={status} topBarStart={<Probe/>}/></div></>;
}
createRoot(document.getElementById('root')!).render(<App/>);

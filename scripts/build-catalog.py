from pathlib import Path
import json,re,shutil,subprocess
root=Path(__file__).resolve().parent.parent
vendor=root/'vendor/doory'
out=root/'src/catalog'
if out.exists():shutil.rmtree(out)
out.mkdir(parents=True)
for name in ['photos','thumbs']:shutil.copytree(vendor/'templates'/name,out/name)
for script in ['generate_shapes.py','generate_graphics.py']:subprocess.run(['python3',str(vendor/script),str(out/'elements')],check=True)
manifest=json.loads((vendor/'templates/manifest.json').read_text())
templates=[]
for entry in manifest['templates']:
 doc=json.loads((vendor/'templates'/(entry['slug']+'.json')).read_text())
 templates.append({**entry,'document':doc,'id':entry['slug'],'width':doc['width'],'height':doc['height'],'page_count':len(doc['pages']),'thumbnail_url':'thumbs/'+entry['slug']+'.webp'})
(out/'templates.json').write_text(json.dumps(templates))
elements=[]
for p in sorted((out/'elements').rglob('*.svg')):
 content=p.read_text();colors=list(dict.fromkeys(re.findall(r'#[0-9a-fA-F]{6}',content)))
 name=p.stem.replace('-',' ').replace('_',' ').title();pack=p.relative_to(out/'elements').parts[0]
 elements.append({'id':str(p.relative_to(out)),'name':name,'kind':'illustration','style':'','pack':{'id':pack,'slug':pack,'name':pack.replace('-',' ').title()},'tags':name.lower().split(),'svg_url':str(p.relative_to(out)),'width':100,'height':100,'colors':colors,'is_recolorable':bool(colors)})
(out/'elements.json').write_text(json.dumps(elements))
print(f'Local catalogue: {len(templates)} templates, {len(elements)} original CC0 graphics/shapes.')

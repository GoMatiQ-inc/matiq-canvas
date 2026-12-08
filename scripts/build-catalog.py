from pathlib import Path
import json,re,shutil,subprocess,html,textwrap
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
# Original tool-owned starters use the same editable document source for their preview.
for source in sorted((root/'templates').glob('*.json')):
 entry=json.loads(source.read_text());doc=entry['document'];w,h=doc['width'],doc['height'];page=doc['pages'][0]
 svg=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">',f'<rect width="{w}" height="{h}" fill="{page["background"]["color"]}"/>']
 for node in page['objects']:
  x,y=node['left'],node['top'];fill=html.escape(node['fill'],quote=True)
  if node['type']=='rect':svg.append(f'<rect x="{x}" y="{y}" width="{node["width"]}" height="{node["height"]}" fill="{fill}"/>')
  elif node['type']=='textbox':
   size=node['fontSize'];lines=[]
   for line in node['text'].split('\n'):lines.extend(textwrap.wrap(line,max(1,int(node['width']/(size*.54)))) or [''])
   svg.append(f'<text fill="{fill}" font-family="Arial,sans-serif" font-size="{size}" font-weight="{node.get("fontWeight",400)}">')
   for i,line in enumerate(lines):svg.append(f'<tspan x="{x}" y="{y+size*.85+i*size*node.get("lineHeight",1.2)}">{html.escape(line)}</tspan>')
   svg.append('</text>')
  else:raise ValueError('Add preview rendering for the original template object type: '+node['type'])
 svg.append('</svg>');thumb='thumbs/'+entry['slug']+'.svg';(out/thumb).write_text(''.join(svg))
 templates.append({**entry,'id':entry['slug'],'width':w,'height':h,'page_count':len(doc['pages']),'thumbnail_url':thumb})
(out/'templates.json').write_text(json.dumps(templates))
elements=[]
for p in sorted((out/'elements').rglob('*.svg')):
 content=p.read_text();colors=list(dict.fromkeys(re.findall(r'#[0-9a-fA-F]{6}',content)))
 name=p.stem.replace('-',' ').replace('_',' ').title();pack=p.relative_to(out/'elements').parts[0]
 elements.append({'id':str(p.relative_to(out)),'name':name,'kind':'illustration','style':'','pack':{'id':pack,'slug':pack,'name':pack.replace('-',' ').title()},'tags':name.lower().split(),'svg_url':str(p.relative_to(out)),'width':100,'height':100,'colors':colors,'is_recolorable':bool(colors)})
(out/'elements.json').write_text(json.dumps(elements))
print(f'Local catalogue: {len(templates)} templates, {len(elements)} original CC0 graphics/shapes.')

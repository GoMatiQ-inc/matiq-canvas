#!/usr/bin/env python3
"""Collect exact dependency license text from filtered Cargo metadata and pinned supplements."""
import argparse,hashlib,json,re
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('--metadata',type=Path,required=True);parser.add_argument('--target',required=True);parser.add_argument('--engine',choices=['photo','print'],default='photo');args=parser.parse_args()
root=Path(__file__).resolve().parent.parent
metadata=json.loads(args.metadata.read_text());selected={node['id'] for node in metadata['resolve']['nodes']}
config=json.loads((root/'licenses/native-license-sources.json').read_text());supplements=config['sources'];encodings=config.get('encodings',[])
license_name=re.compile(r'^(licen[cs]e|copying|notice|copyright)([._-]|$)',re.I)
texts={};originals={};packages=[];missing=[];first_party=[]
for package in sorted(metadata['packages'],key=lambda p:(p['name'],p['version'])):
 if package['id'] not in selected or package['name'] in ['canvas-engine','canvas-print-engine']:continue
 folder=Path(package['manifest_path']).parent
 if package['name']=='canvas-owned-platform':
  license_file=(folder/package['license_file']).resolve()
  if package['source'] is not None or folder.resolve()!=(root/'native/platform').resolve() or license_file!=(root/'LICENSE').resolve():raise RuntimeError('Confirm the first-party platform crate and exact root license before collecting notices.')
  first_party.append({'name':package['name'],'version':package['version'],'source':'path:native/platform','license':'LicenseRef-MatiQ-No-Sale','licenseFile':'LICENSE','sha256':hashlib.sha256(license_file.read_bytes()).hexdigest()})
  continue
 candidates=[file for file in folder.rglob('*') if file.is_file() and (license_name.match(file.name) or file.name.lower() in ['readme.ijg','patents','authors'])]
 if not candidates:
  parent=folder.parent
  for _ in range(4):
   if (parent/'Cargo.toml').exists():candidates=[file for file in parent.iterdir() if file.is_file() and (license_name.match(file.name) or file.name.lower() in ['readme.ijg','patents','authors'])]
   if candidates:break
   parent=parent.parent
 entries=[]
 for file in sorted(candidates):
  content=file.read_bytes()
  if len(content)>2*1024*1024:raise RuntimeError('Inspect the oversized dependency notice: '+package['name'])
  source_digest=hashlib.sha256(content).hexdigest();encoding=next((e for e in encodings if e['package']==package['name']+'@'+package['version'] and e['name']==file.name),None);extra={}
  if encoding:
   if encoding['sha256']!=source_digest:raise RuntimeError('Reverify the pinned notice encoding before collecting '+package['name']+'/'+file.name)
   originals[source_digest]=content;content=content.decode(encoding['encoding']).encode('utf8');extra={'sourceSha256':source_digest,'sourceEncoding':encoding['encoding'],'original':'originals/'+source_digest+'.txt'}
  else:
   try:content.decode('utf8')
   except UnicodeDecodeError as error:raise RuntimeError('Pin the verified source encoding and hash for '+package['name']+'@'+package['version']+'/'+file.name+' before redistribution') from error
  digest=hashlib.sha256(content).hexdigest();texts[digest]=content;entries.append({'name':file.name,'sha256':digest,**extra})
 for supplement in supplements:
  if package['name']+'@'+package['version'] not in supplement['packages']:continue
  for entry in supplement['files']:
   content=(root/entry['file']).read_bytes();digest=hashlib.sha256(content).hexdigest()
   if digest!=entry['sha256']:raise RuntimeError('Restore the exact-source license supplement: '+entry['file'])
   texts[digest]=content;entries.append({'name':Path(entry['file']).name,'sha256':digest,'source':entry['source']})
 if not entries:missing.append(package['name']+'@'+package['version'])
 entry={'name':package['name'],'version':package['version'],'source':package['source'],'license':package['license'],'texts':entries}
 if package['source'] is None and (folder/'UPSTREAM.json').exists():
  provenance=json.loads((folder/'UPSTREAM.json').read_text());entry['upstream']={k:provenance[k] for k in ['repository','revision','path','license'] if k in provenance}
 packages.append(entry)
if missing:raise RuntimeError('Retrieve exact-source license texts before redistributing: '+', '.join(missing))
output=root/('licenses/native-print' if args.engine=='print' else 'licenses/native');output.mkdir(exist_ok=True)
index={'schema':1,'target':args.target,'cargoLockSha256':hashlib.sha256((root/('native/print-engine/Cargo.lock' if args.engine=='print' else 'native/engine/Cargo.lock')).read_bytes()).hexdigest(),'scope':'Cargo dependency closure from the explicitly filtered metadata; target qualification is separate','components':packages,'firstPartyComponents':first_party}
if originals:
 (output/'originals').mkdir(exist_ok=True)
 for digest,content in originals.items():(output/'originals'/(digest+'.txt')).write_bytes(content)
(output/'components.json').write_text(json.dumps(index,indent=2,ensure_ascii=False)+'\n')
chunks=[b'Third-party native dependency license texts. These retain their original terms.\nSee components.json for exact package/source associations.\n']
for digest,content in sorted(texts.items()):chunks.extend([('\n=== SHA-256 '+digest+' ===\n').encode(),content,b'\n'])
(output/'LICENSE-TEXTS.txt').write_bytes(b''.join(chunks))
print(f'Retained {len(texts)} distinct notice texts for {len(packages)} dependency packages.')

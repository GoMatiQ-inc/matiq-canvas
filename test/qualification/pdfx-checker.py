#!/usr/bin/env python3
"""Exercise a separate development checker; never a Canvas runtime dependency."""
import argparse,hashlib,json,subprocess,tempfile
from pathlib import Path
parser=argparse.ArgumentParser();parser.add_argument('--checker',type=Path,required=True);parser.add_argument('--candidate',type=Path,required=True);parser.add_argument('--report',type=Path,required=True);args=parser.parse_args()
original=args.candidate.read_bytes();source_hash=hashlib.sha256(original).hexdigest();results=[]
def rename_key(data,key):
 assert key in data, 'The fixture must contain '+key.decode()
 return data.replace(key,b'/'+b'X'*(len(key)-1))
with tempfile.TemporaryDirectory(prefix='canvas-pdfx-checker-') as temporary:
 folder=Path(temporary)
 cases=[('native-candidate',original,True),('optional-bleed-box-absent',rename_key(original,b'/BleedBox'),True)]
 for name,key in [('missing-output-intent',b'/OutputIntents'),('missing-font-program',b'/FontFile2'),('missing-trapping-declaration',b'/Trapped'),('missing-trim-and-art-box',b'/TrimBox'),('missing-xmp',b'/Metadata')]:cases.append((name,rename_key(original,key),False))
 assert b'/ArtBox' not in original, 'The trim negative needs no alternative ArtBox.'
 assert original.count(b'/N 4')==1, 'Use a fixture with exactly one CMYK profile component declaration.'
 cases.append(('icc-channel-count-mismatch',original.replace(b'/N 4',b'/N 3'),False))
 for name,data,expected in cases:
  candidate=folder/(name+'.pdf');candidate.write_bytes(data)
  run=subprocess.run([str(args.checker),'--check','--level','x4',str(candidate)],capture_output=True,text=True,timeout=30)
  try:result=json.loads(run.stdout)
  except json.JSONDecodeError:raise RuntimeError('The checker did not return JSON for '+name+': '+run.stderr[-2000:])
  accepted=run.returncode==0 and result.get('compliant') is True
  entry={'case':name,'sha256':hashlib.sha256(data).hexdigest(),'exitCode':run.returncode,'accepted':accepted,'expectedAcceptance':expected,'engine':result.get('engine'),'findings':result.get('findings'),'codes':[item.get('code') for item in result.get('issues',[])]}
  results.append(entry);print(json.dumps(entry),flush=True)
  if run.returncode not in (0,1,2) or accepted!=expected:raise RuntimeError('Independent checker qualification failed on '+name+'. Preserve the original fixture and inspect the result before claiming conformance.')
assert hashlib.sha256(args.candidate.read_bytes()).hexdigest()==source_hash, 'The qualification must preserve the supplied PDF.'
args.report.parent.mkdir(parents=True,exist_ok=True);args.report.write_text(json.dumps({'schema':1,'candidateSha256':source_hash,'scope':'Native vector/text smoke fixture and six mandatory-fault mutations; this does not establish complete standard coverage or app release qualification','results':results},indent=2)+'\n')

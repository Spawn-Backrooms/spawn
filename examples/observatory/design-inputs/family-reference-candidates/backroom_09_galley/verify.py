"""Check retained sources, both blueprint rows, the model, and the eight view embeds."""
import base64,hashlib,json,re
import xml.etree.ElementTree as ET
from pathlib import Path
root=Path(__file__).resolve().parent
repo=root.parents[2]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):return json.loads(p.read_text())
q=read(root/'requirements.json')
for s in q['sourcePins']:
    p=repo/s['path'];assert p.stat().st_size==s['bytes'] and sha(p)==s['sha256'], s['path']
source=read(repo/'authoring/blueprint-assets.v1.json')['blueprints']
expected=[b for b in source if b['blueprintId'] in ('DAYBREAK-58','EMBER-51')]
assert q['blueprints']==expected and [len(b['interior']['workflow']) for b in expected]==[4,5]
ports=next(x for x in read(repo/'web/assets/catalog-v1/catalog.json')['assets'] if x['sourceAssetId']==q['sourceAssetId'])
assert q['ports']==ports['anchors'] and ports['rootNode']==q['rootNode'] and q['candidateAssetId']==ports['assetId']
assert read(root/'scene-audit.json')['anchorFrames']==4
assert set(q['acceptance'].values())=={False}
pairs=sorted((root/'views').glob('*.svg'))
assert len(pairs)==8
for p in pairs:
    img=ET.parse(p).getroot().find('{http://www.w3.org/2000/svg}image')
    assert base64.b64decode(img.attrib['href'].split(',',1)[1],validate=True)==p.with_suffix('.jpg').read_bytes()
for line in (root/'SHA256SUMS').read_text().splitlines():
    expected,p=line.split('  ',1)
    assert sha(root/p)==expected, p
print('PASS: 7 source files, 2 exact blueprint rows, 9 stages, 4 frames, 8 bound SVG/JPEG view pairs, preserved media/source checksums')

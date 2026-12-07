"""Read a public JavaScript data bundle without evaluating JavaScript.

Only arrays/objects, identifier keys, finite numbers, strings without template
interpolation, booleans and null are admitted. Calls, spreads and expressions
inside the extracted data are rejected. The explicit public map which adds
resident instruction text is reproduced as data processing after extraction.
"""
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).parent
REPO = ROOT.parent / 'spawn-observatory'
SOURCE = ROOT / 'catalog-direct.js'
source_bytes = SOURCE.read_bytes()
source = source_bytes.decode('utf-8')

class LiteralParser:
    def __init__(self, text, pos=0): self.text, self.pos = text, pos
    def ws(self):
        while self.pos < len(self.text) and self.text[self.pos].isspace(): self.pos += 1
    def token(self, expected):
        self.ws()
        if not self.text.startswith(expected, self.pos): raise ValueError(f'Expected {expected!r} at {self.pos}')
        self.pos += len(expected)
    def string(self):
        delimiter = self.text[self.pos]; self.pos += 1; result = []
        escapes = {'n':'\n','r':'\r','t':'\t','b':'\b','f':'\f','v':'\v','0':'\0','\\':'\\','`':'`',"'":"'",'"':'"','$':'$'}
        while self.pos < len(self.text):
            ch = self.text[self.pos]; self.pos += 1
            if ch == delimiter: return ''.join(result)
            if delimiter == '`' and ch == '$' and self.text[self.pos:self.pos+1] == '{': raise ValueError('Template interpolation is forbidden')
            if ch != '\\': result.append(ch); continue
            escape = self.text[self.pos]; self.pos += 1
            if escape in escapes: result.append(escapes[escape]); continue
            if escape in ('u','x'):
                length = 4 if escape == 'u' else 2
                value = self.text[self.pos:self.pos+length]
                if not re.fullmatch('[0-9a-fA-F]{'+str(length)+'}',value): raise ValueError('Invalid string escape')
                result.append(chr(int(value,16))); self.pos += length; continue
            raise ValueError(f'Unsupported string escape {escape!r}')
        raise ValueError('Unterminated string')
    def value(self):
        self.ws(); ch = self.text[self.pos]
        if ch in ('`','"',"'"): return self.string()
        if ch == '[':
            self.pos += 1; result = []; self.ws()
            if self.text[self.pos] == ']': self.pos += 1; return result
            while True:
                result.append(self.value()); self.ws(); ch = self.text[self.pos]; self.pos += 1
                if ch == ']': return result
                if ch != ',': raise ValueError(f'Expected comma in array at {self.pos}')
        if ch == '{':
            self.pos += 1; result = {}; self.ws()
            if self.text[self.pos] == '}': self.pos += 1; return result
            while True:
                self.ws()
                if self.text[self.pos] in ('`','"',"'"): key = self.string()
                else:
                    match = re.match(r'[A-Za-z_$][A-Za-z0-9_$]*',self.text[self.pos:])
                    if not match: raise ValueError(f'Expected object key at {self.pos}')
                    key = match.group(); self.pos += len(key)
                if key in result: raise ValueError(f'Duplicate key {key}')
                self.token(':'); result[key] = self.value(); self.ws(); ch = self.text[self.pos]; self.pos += 1
                if ch == '}': return result
                if ch != ',': raise ValueError(f'Expected comma in object at {self.pos}')
        for token,value in [('true',True),('false',False),('null',None)]:
            if self.text.startswith(token,self.pos): self.pos += len(token); return value
        match = re.match(r'-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?',self.text[self.pos:])
        if match: self.pos += len(match.group()); return json.loads(match.group())
        raise ValueError(f'Nonliteral expression at {self.pos}: {self.text[self.pos:self.pos+50]!r}')

arrays = {}
for match in re.finditer(r'(?:var |,)([A-Za-z_$][\w$]*)=\[\{id:', source):
    start = match.end() - len('[{id:')
    parser = LiteralParser(source,start)
    arrays[match.group(1)] = parser.value()
assert set(arrays) == set(['s','c','l','u','d','f','p','m','h','g','_'])
assert 'y=[...s,...c,...l,...u,...d,...f,...p,...m,...h,...g].map(e=>({...e,residents:e.residents.map(t=>({...t,instruction:e.workflow.filter(e=>e.roleId===t.id).map(e=>e.action).join(` `)}))}))' in source
rooms = [room for group in ['s','c','l','u','d','f','p','m','h','g'] for room in arrays[group]]
districts = arrays['_']
for room in rooms:
    for role in room['residents']:
        role['instruction'] = ' '.join(step['action'] for step in room['workflow'] if step['roleId'] == role['id'])
native_match = re.search(r',v=new Map\(',source)
assert native_match
native_pairs = LiteralParser(source,native_match.end()).value()
native_targets = [{'id':name,'room_id':room_id} for name,room_id in native_pairs]

def canonical(value): return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'))
def sha(value): return hashlib.sha256(value).hexdigest()
atlas = json.loads((REPO/'backrooms/catalogue/bull-atlas.v1.json').read_text())
by_id = {room['id']:room for room in rooms}
assert len(rooms) == len(by_id) == 100
assert set(by_id) == {room['id'] for room in atlas['rooms']}
district_by_id = {district['id']:district for district in districts}
assert len(districts) == len(district_by_id) == 10
topics = [{'id':topic['id'],'label':topic['name'],'districtId':district['id']} for district in districts for topic in district['topics']]
assert len(topics) == len({topic['id'] for topic in topics}) == 31
differences = []
for record in atlas['rooms']:
    room = by_id[record['id']]
    roles = {role['id']:role['kind'] for role in room['residents']}
    projected = {'id':room['id'],'definition_hash':'sha256:'+sha(canonical(room).encode()),'input':room['brief'],'deliverable':room['output'],'acceptance':room['acceptance'],'stages':[{'id':stage['id'],'contributor':roles[stage['roleId']],'evidence':stage.get('manualEvidence','text')} for stage in room['workflow']],'exchanges':[{'target':edge['target'],'request':edge['description']} for edge in room['exchanges']]}
    if projected != record: differences.append({'id':record['id'],'fields':[key for key in projected if projected[key] != record[key]],'exportedHash':projected['definition_hash'],'pinnedHash':record['definition_hash']})
    assert room['district'] in district_by_id
    assert room['topic'] in {topic['id'] for topic in district_by_id[room['district']]['topics']}
assert sorted(native_targets,key=lambda x:x['id']) == sorted(atlas['native_targets'],key=lambda x:x['id'])

source_record = {'url':'https://spawnbackrooms.com/backrooms','sha256':sha((ROOT/'backrooms-direct.html').read_bytes()),'assetUrl':'https://spawnbackrooms.com/assets/catalog-BMntsbsg.js','assetSha256':sha(source_bytes),'assetBytes':len(source_bytes),'classification':'Public blueprint definitions and editorial subject taxonomy; not installed-room, resident-identity or campus-owner evidence.'}
metadata = {'format':'spawn-observatory.atlas-metadata/v1','source':source_record,'districts':[{'id':d['id'],'label':d['name'],'description':d['description']} for d in districts],'topics':topics,'blueprints':[{'id':r['id'],'districtId':r['district'],'topicId':r['topic'],'capability':r['capability'],'method':r['method'],'workspaceKind':r['workspaceKind'],'nativeCapabilities':r['nativeCapabilities'],'requirements':r['requirements'],'tags':r['tags'],'residents':r['residents'],'workflow':r['workflow']} for r in sorted(rooms,key=lambda x:x['id'])]}
(ROOT/'atlas-metadata.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n')
(ROOT/'public-blueprint-definitions.json').write_text(json.dumps({'districts':districts,'rooms':rooms,'native_targets':native_targets},ensure_ascii=False,indent=2)+'\n')
report = {'source':source_record,'blueprints':len(rooms),'districts':len(districts),'topics':len(topics),'roles':dict(Counter(role['kind'] for room in rooms for role in room['residents'])),'workflowStages':sum(len(room['workflow']) for room in rooms),'directedRequests':sum(len(room['exchanges']) for room in rooms),'districtCounts':dict(Counter(room['district'] for room in rooms)),'definitionDifferences':differences,'nativeTargetsMatch':True,'extraction':'Strict literal parser, no JavaScript execution; public instruction mapping reproduced with role-keyed workflow actions.'}
(ROOT/'audit-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(report,ensure_ascii=False,indent=2))

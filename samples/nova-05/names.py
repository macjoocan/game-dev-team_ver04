from pathlib import Path
import struct,json
dst=Path(__file__).resolve().parent/'final'
path=dst/'character.glb'
raw=path.read_bytes()
count=struct.unpack_from('<I',raw,12)[0]
doc=json.loads(raw[20:20+count])
for mesh in doc['meshes']:
 if mesh['name'].startswith('Nova_') and mesh['name'].endswith('.001'):
  mesh['name']=mesh['name'][:-4]
assert len(set(m['name'] for m in doc['meshes']))==9
data=json.dumps(doc,ensure_ascii=False,separators=(',',':')).encode('utf8')
data+=b' '*(-len(data)%4)
binary=raw[20+count:]
path.write_bytes(raw[:8]+struct.pack('<II',20+len(data)+len(binary),len(data))+raw[16:20]+data+binary)

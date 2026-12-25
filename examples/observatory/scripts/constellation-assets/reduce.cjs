// Input and output buffers are temporary build products. No room or site data is embedded in this file.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const packageLoader = process.env.CONSTELLATION_NODE_MODULES
  ? require('node:module').createRequire(path.resolve(process.env.CONSTELLATION_NODE_MODULES,'..','constellation-dependencies.cjs'))
  : require;
const { MeshoptSimplifier: opt } = packageLoader('meshoptimizer');
const watlas = packageLoader('watlas');
async function main() {
  const [dir, targetArg='1800', sizeArg='256'] = process.argv.slice(2);
  const goal = Number(targetArg), size = Number(sizeArg);
  const binary = (name, T) => {
    const bytes = fs.readFileSync(path.join(dir, name));
    return new T(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  };
  const save = (name, buffer) => fs.writeFileSync(path.join(dir, name), Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength));
  await Promise.all([opt.ready, watlas.Initialize()]);
  const pos = binary('position', Float32Array), highIndex = binary('index', Uint32Array);
  const posRemap = opt.generatePositionRemap(pos, 3);
  const welded = Uint32Array.from(highIndex, i => posRemap[i]);
  const dimensions = [0,0,0,0,0,0];
  for (let i=0; i<pos.length/3; i++) {
    for (let j=0; j<3; j++) {
      if (pos[3*i+j] < pos[3*dimensions[j]+j]) dimensions[j]=i;
      if (pos[3*i+j] > pos[3*dimensions[j+3]+j]) dimensions[j+3]=i;
    }
  }
  const locks=new Uint8Array(pos.length/3);
  for(const i of dimensions) locks[posRemap[i]]=1;
  let [low,error]=opt.simplifyWithAttributes(welded, pos, 3, new Float32Array(pos.length/3), 1, [0], locks, goal*3, 1, ['Prune','Permissive']);
  if(low.length>goal*3*1.10) [low,error]=opt.simplifySloppy(welded,pos,3,locks,goal*3,1);
  if(low.length<3||low.length>goal*3*1.10) throw Error('Could not satisfy the triangle budget');
  const [compact,n]=opt.compactMesh(low);
  const xyz=new Float32Array(n*3);
  for(let i=0;i<compact.length;i++) if(compact[i]<n) xyz.set(pos.subarray(3*i,3*i+3),3*compact[i]);
  const atlas=new watlas.Atlas();
  atlas.addMesh({vertexPositionData:xyz, vertexCount:n, vertexPositionStride:12, indexData:low, indexCount:low.length});
  atlas.generate({},{resolution:size,padding:2,bilinear:true,rotateCharts:true});
  const m=atlas.getMesh(0), idx=new Uint32Array(m.indexCount);
  m.getIndexArray(idx);
  const p=new Float32Array(m.vertexCount*3), uv=new Float32Array(m.vertexCount*2);
  for(let i=0;i<m.vertexCount;i++) {
    const v=m.getVertex(i);
    p.set(xyz.subarray(3*v.xref,3*v.xref+3),i*3);
    uv.set([v.uv[0]/atlas.width,v.uv[1]/atlas.height],i*2);
  }
  if(atlas.atlasCount>1)throw Error('Multiple atlas pages require independent materials');
  save('low-index',idx); save('low-position',p); save('low-uv',uv);
  fs.writeFileSync(path.join(dir,'simplification.json'),JSON.stringify({highTriangles:highIndex.length/3,lowTriangles:low.length/3,vertices:m.vertexCount,relativeError:error,charts:atlas.chartCount}));
  atlas.delete();
}
main().catch(e=>{console.error(e);process.exitCode=1;});

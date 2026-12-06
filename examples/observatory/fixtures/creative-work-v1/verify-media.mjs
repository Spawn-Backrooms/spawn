// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Optional authoring qualification. Ordinary fixture checks require only Node.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {generateCorpus} from './generate-corpus.mjs';
const root=dirname(fileURLToPath(import.meta.url));
const sha=b=>`sha256:${createHash('sha256').update(b).digest('hex')}`;
if(!process.argv.includes('--write')) throw new Error('Explicit --write is required to retain new media verification.');
const corpusBytes=readFileSync(resolve(root,'corpus.json'));const corpus=JSON.parse(corpusBytes);
const records=new Map(corpus.artifacts.map(a=>[a.artifact_id,a]));
const files=[];
for(const a of corpus.artifacts.filter(a=>a.media_type==='video/webm')){
  const path=resolve(root,a.path);if(sha(readFileSync(path))!==a.sha256)throw new Error('FIXTURE_MEDIA_DIGEST');
  const decoded=spawnSync('ffmpeg',['-hide_banner','-v','error','-i',path,'-f','null','-'],{encoding:'utf8'});
  if(decoded.status!==0 || decoded.stderr)throw new Error('FIXTURE_MEDIA_DECODE');
  const probed=spawnSync('ffprobe',['-v','error','-count_frames','-show_entries','stream=codec_name,width,height,nb_read_frames:format=duration','-of','json',path],{encoding:'utf8'});
  if(probed.status!==0)throw new Error('FIXTURE_MEDIA_PROBE');const info=JSON.parse(probed.stdout);const stream=info.streams[0];
  if(stream.width!==a.width || stream.height!==a.height || Number(info.format.duration)*1000!==a.duration_ms)throw new Error('FIXTURE_MEDIA_METADATA');
  files.push({path:a.path,sha256:a.sha256,codec:stream.codec_name,width:stream.width,height:stream.height,decoded_frames:Number(stream.nb_read_frames),duration_ms:Number(info.format.duration)*1000,exit_code:0,stderr:''});
}
const source=records.get('creative:animatic'),output=records.get('creative:teaser'),selection=records.get('creative:footage-selection');
const range=JSON.parse(readFileSync(resolve(root,selection.path))).selected_range;
const filter=`trim=start=${range.start_ms/1000}:end=${range.end_ms/1000},setpts=PTS-STARTPTS`;
function decode(path,trim){const run=spawnSync('ffmpeg',['-hide_banner','-v','error','-i',resolve(root,path),...(trim?['-vf',trim]:[]),'-an','-fps_mode','passthrough','-pix_fmt','yuv420p','-f','rawvideo','pipe:1'],{maxBuffer:8_000_000});if(run.status!==0)throw new Error('FIXTURE_MEDIA_FRAME_DECODE');return run.stdout;}
const selected=decode(source.path,filter),actual=decode(output.path);
if(!selected.equals(actual) || sha(selected)!==output.derivation.decoded_source_slice_sha256 || sha(actual)!==output.derivation.decoded_output_sha256)throw new Error('FIXTURE_MEDIA_FRAME_DERIVATION');
let rebuild={performed:false};
if(process.argv.includes('--rebuild')){
  const temp=mkdtempSync(join(tmpdir(),'spawn-creative-rebuild-'));
  try{generateCorpus(temp);for(const a of corpus.artifacts)if(!readFileSync(resolve(temp,a.path)).equals(readFileSync(resolve(root,a.path))))throw new Error('FIXTURE_REBUILD_MISMATCH');
    if(!readFileSync(resolve(temp,'corpus.json')).equals(corpusBytes))throw new Error('FIXTURE_REBUILD_MANIFEST');
    rebuild={performed:true,separate_temporary_directory:true,artifacts_compared:corpus.artifacts.length,all_bytes_identical:true,manifest_bytes_identical:true};
  }finally{rmSync(temp,{recursive:true,force:true});}
}
const receipt={schema_version:'creative-media-verification/1',mode:'fixture',checked_at:new Date().toISOString(),corpus_sha256:sha(corpusBytes),toolchain:corpus.generator,rebuild,
  decode:{command:'ffmpeg -hide_banner -v error -i <file> -f null -',probe_command:'ffprobe -v error -count_frames -show_entries stream=codec_name,width,height,nb_read_frames:format=duration -of json <file>',files},
  derivation:{command:'ffmpeg -i <source> -vf trim=start=2:end=5,setpts=PTS-STARTPTS -an -fps_mode passthrough -pix_fmt yuv420p -f rawvideo pipe:1; compare all bytes with decoded teaser',source_sha256:source.sha256,output_sha256:output.sha256,selection_sha256:selection.sha256,start_ms:range.start_ms,end_ms:range.end_ms,pixel_format:'yuv420p',decoded_bytes:actual.length,decoded_source_slice_sha256:sha(selected),decoded_output_sha256:sha(actual),equal:true},
  limitations:['Retained local codec decoding, exact decoded range derivation and reproducibility evidence; browser playback and composed-interface acceptance remain separate.','Ordinary checks require no FFmpeg.']};
writeFileSync(resolve(root,'media-verification.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({mode:'fixture',videos:files.length,decoded_selected_frames:actual.length/(output.width*output.height*3/2),decoded_frames_identical:true,rebuild}));

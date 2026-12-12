// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { mkdirSync, writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { WIDTH, HEIGHT, PATCH, plate, encodePng, decodePng, readWebmMetadata } from './media.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const sha = data => `sha256:${createHash('sha256').update(data).digest('hex')}`;
const json = value => `${JSON.stringify(value, null, 2)}\n`;

export function generateCorpus(output = root) {
  const artifacts = []; const byId = new Map();
  mkdirSync(join(output, 'artifacts'), { recursive: true });
  function put(id, filename, bytes, attributes) {
    writeFileSync(join(output, 'artifacts', filename), bytes);
    const record = { artifact_id: `creative:${id}`, revision: '1', path: `artifacts/${filename}`, sha256: sha(bytes), bytes: bytes.length, license: 'Apache-2.0', attribution: 'Copyright 2026 SPAWN', provenance: 'New deterministic synthetic fixture authored in this repository; no externally sourced media.', permitted_transformations: ['inspect', 'copy', 'redistribute', 'derive'], ...attributes };
    artifacts.push(record); byId.set(id, record); return record;
  }
  const ref = id => { const r = byId.get(id); return { artifact_id: r.artifact_id, revision: r.revision, sha256: r.sha256 }; };
  function document(id, filename, content, description, inputs = []) {
    return put(id, filename, Buffer.from(json(content)), { media_type: 'application/json', description, causal_inputs: inputs.map(ref) });
  }
  for (const [id, name, kind, description] of [
    ['source-frame', 'source-frame.png', 'original', 'Synthetic stone panel with copper ring and green strip. A narrow dark scratch crosses the approved central patch.'],
    ['edit-mask', 'edit-mask.png', 'mask', 'White rectangular editable region at x136 y48, width32 height80. Black pixels are outside the approved edit.'],
    ['candidate-1', 'candidate-1.png', 'candidate', 'First restoration candidate removes the lower scratch but leaves a dark upper segment; review requests a correction.'],
    ['corrected-master', 'corrected-master.png', 'corrected', 'Accepted second candidate restores the entire approved patch. All pixels outside the mask match the source exactly.']
  ]) put(id, name, encodePng(plate(kind)), { media_type: 'image/png', width: WIDTH, height: HEIGHT, description, revision: id === 'corrected-master' ? '2' : '1', causal_inputs: id === 'source-frame' ? [] : id === 'edit-mask' ? [ref('source-frame')] : [ref('source-frame'), ref('edit-mask')] });

  const tmp = mkdtempSync(join(tmpdir(), 'spawn-creative-media-'));
  try {
    function video(id, filename, seconds, damaged, startFrame = 0) {
      const frames = [];
      const board=id==='animatic'?JSON.parse(readFileSync(join(output,'artifacts','shot-board.json'))):null;
      for (let frame = startFrame; frame < startFrame + seconds * 10; frame++) {
        const shot=board?.shots.find(s=>s.start_ms<=frame*100 && s.end_ms>frame*100);
        if(board && !shot) throw new Error('FIXTURE_SHOT_RANGE');
        const inputId=shot?shot.reference.artifact_id.replace(/^creative:/,''):damaged?'source-frame':'corrected-master';
        const input=byId.get(inputId); const inputBytes=readFileSync(join(output,input.path));
        if(sha(inputBytes)!==input.sha256 || (shot && shot.reference.sha256!==input.sha256)) throw new Error('FIXTURE_VIDEO_INPUT');
        const rgba = decodePng(inputBytes).pixels;
        // Original synthetic motion: the small camera marker advances along the lower border.
        const marker = 24 + (frame * 2) % 264;
        for (let y = 162; y < 166; y++) for (let x = marker; x < marker + 8; x++) rgba.set([76, 255, 169, 255], (y * WIDTH + x) * 4);
        const rgb = Buffer.alloc(WIDTH * HEIGHT * 3);
        for (let p = 0; p < WIDTH * HEIGHT; p++) rgba.copy(rgb, p * 3, p * 4, p * 4 + 3);
        frames.push(rgb);
      }
      const dest = join(tmp, filename);
      const args = ['-hide_banner', '-loglevel', 'error', '-y', '-fflags', '+bitexact', '-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', `${WIDTH}x${HEIGHT}`, '-framerate', '10', '-i', 'pipe:0', '-an', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-threads', '1', '-row-mt', '0', '-deadline', 'best', '-cpu-used', '0', '-crf', '32', '-b:v', '0', '-g', '100', '-flags:v', '+bitexact', '-map_metadata', '-1', '-fflags', '+bitexact', dest];
      const run = spawnSync('ffmpeg', args, { input: Buffer.concat(frames), maxBuffer: 2_000_000 });
      if (run.status !== 0) throw new Error(`Fixture video generation requires ffmpeg/libvpx-vp9: ${run.stderr?.toString().slice(0,600)}`);
      const bytes = readFileSync(dest); const metadata = readWebmMetadata(bytes);
      put(id, filename, bytes, { media_type: 'video/webm', width: metadata.width, height: metadata.height, duration_ms: metadata.duration_ms, frame_rate: 10, codec: metadata.codec, description: id === 'source-footage' ? 'Ten-second synthetic source footage. No audio or people.' : id === 'animatic' ? 'Ten-second integrated animatic using the accepted restoration and the numbered shot board. No audio.' : 'Three-second teaser of approved animatic time range 2000–5000 ms. No audio.', causal_inputs: id === 'source-footage' ? [ref('source-frame')] : id === 'animatic' ? [ref('corrected-master'), ref('shot-board')] : [ref('animatic')] });
    }
    function trimTeaser() {
      const source=byId.get('animatic'); const selectionRef=byId.get('footage-selection');
      const sourcePath=join(output,source.path); const selection=JSON.parse(readFileSync(join(output,selectionRef.path)));
      if(sha(readFileSync(sourcePath))!==source.sha256 || selection.source.sha256!==source.sha256) throw new Error('FIXTURE_TRIM_INPUT');
      const {start_ms,end_ms}=selection.selected_range;
      const trim=`trim=start=${start_ms/1000}:end=${end_ms/1000},setpts=PTS-STARTPTS`;
      const destination=join(tmp,'teaser.webm');
      const args=['-hide_banner','-loglevel','error','-y','-fflags','+bitexact','-i',sourcePath,'-an','-vf',trim,'-r','10','-c:v','libvpx-vp9','-lossless','1','-pix_fmt','yuv420p','-threads','1','-row-mt','0','-deadline','best','-cpu-used','0','-g','100','-flags:v','+bitexact','-map_metadata','-1','-fflags','+bitexact',destination];
      const run=spawnSync('ffmpeg',args,{encoding:'utf8'});
      if(run.status!==0) throw new Error(`FIXTURE_TRIM_FAILED: ${run.stderr}`);
      function decoded(path,filter) {
        const result=spawnSync('ffmpeg',['-hide_banner','-v','error','-i',path,...(filter?['-vf',filter]:[]),'-an','-fps_mode','passthrough','-pix_fmt','yuv420p','-f','rawvideo','pipe:1'],{maxBuffer:8_000_000});
        if(result.status!==0) throw new Error('FIXTURE_DECODE_FAILED'); return result.stdout;
      }
      const selected=decoded(sourcePath,trim); const actual=decoded(destination);
      if(!selected.equals(actual)) throw new Error('FIXTURE_TRIM_FRAME_MISMATCH');
      const bytes=readFileSync(destination); const metadata=readWebmMetadata(bytes);
      put('teaser','teaser.webm',bytes,{media_type:'video/webm',width:metadata.width,height:metadata.height,duration_ms:metadata.duration_ms,frame_rate:10,codec:metadata.codec,description:'Lossless VP9 teaser derived by decoding and trimming the exact approved animatic at 2000–5000 ms. No audio.',causal_inputs:[ref('animatic'),ref('footage-selection')],derivation:{operation:'trim-decoded-video',source:ref('animatic'),selection:ref('footage-selection'),start_ms,end_ms,pixel_format:'yuv420p',decoded_bytes:actual.length,decoded_source_slice_sha256:sha(selected),decoded_output_sha256:sha(actual)}});
    }
    document('brief', 'brief.json', { mode: 'fixture', original_id: 'creative:original:commission', task: 'Restore the marked frame, integrate a ten-second shot board and deliver a three-second teaser.', source: ref('source-frame'), mask: ref('edit-mask'), max_attempts_per_task: 2, max_review_cycles: 2, budget: { unit: 'fixture-credit', scale: 0, atomic: '30' }, deadline: '2026-01-01T00:10:00.000Z', consent: 'Synthetic fixture permission only; no live grant.' }, 'Bounded synthetic commissioning brief.', ['source-frame', 'edit-mask']);
    document('review-1', 'review-1.json', { mode: 'fixture', decision_id: 'creative:review:restore:1', actor_id: 'creative:human:director', candidate: ref('candidate-1'), decision: 'request_correction', reason: 'The upper portion of the scratch remains. Restore it without changing pixels outside the existing mask.', cycle: 1 }, 'Retained synthetic human request to correct the exact first candidate.', ['candidate-1']);
    document('review-2', 'review-2.json', { mode: 'fixture', decision_id: 'creative:review:restore:2', actor_id: 'creative:human:director', candidate: ref('corrected-master'), decision: 'accept', reason: 'The entire scratch is removed and the image outside the approved mask is byte-identical.', cycle: 2, supersedes: 'creative:review:restore:1' }, 'Retained synthetic approval of the exact second candidate; approval never transfers to new bytes.', ['corrected-master', 'edit-mask']);
    document('restoration-contribution', 'restoration-contribution.json', { mode: 'fixture', contribution_id: 'creative:contribution:restoration', original_id: 'creative:original:restoration', source: ref('source-frame'), mask: ref('edit-mask'), accepted_master: ref('corrected-master'), decision: ref('review-2'), patch: PATCH, settings: { method: 'apply frozen approved patch inside binary mask', color_space: 'sRGB', outside_mask: 'unchanged' } }, 'GRAIN specialist contribution, distinct from the later SPLICE integrated artifact.', ['source-frame', 'edit-mask', 'corrected-master', 'review-2']);
    document('coverage-audit', 'coverage-audit.json', { mode: 'fixture', contribution_id: 'creative:contribution:coverage-audit', original_id: 'creative:original:coverage-audit', shots: ['shot-01', 'shot-02'], observed_gap: 'None within this synthetic ten-second brief.', performed_in_parallel_with: 'creative:original:restoration' }, 'Parallel shot-coverage contribution retained separately from restoration.', ['brief']);
    document('shot-board', 'shot-board.json', { mode: 'fixture', artifact_id: 'creative:integrated:shot-board', contribution_refs: [ref('restoration-contribution'), ref('coverage-audit')], shots: [{ id: 'shot-01', take_id: 'take-01', start_ms: 0, end_ms: 5000, edit_reason: 'Establish the corrected material and frame.', reference: ref('corrected-master') }, { id: 'shot-02', take_id: 'take-02', start_ms: 5000, end_ms: 10000, edit_reason: 'Continue the moving marker across the test cut.', reference: ref('corrected-master') }], test_cut: { at_ms: 5000, before_shot: 'shot-01', after_shot: 'shot-02' } }, 'Numbered integrated shot board; both sides of the cut retain an edit reason.', ['restoration-contribution', 'coverage-audit']);
    video('source-footage', 'source-footage.webm', 10, true);
    video('animatic', 'animatic.webm', 10, false);
    document('footage-selection', 'footage-selection.json', { mode: 'fixture', selection_id: 'creative:selection:clips', source: ref('animatic'), take_ids: ['take-01'], permitted_ranges: [{ start_ms: 1000, end_ms: 5000 }], selected_range: { start_ms: 2000, end_ms: 5000 }, permissions: { inspect: true, derive_teaser: true, publish: false }, directory_resolution: { role: 'CLIPS-00', installed_room_id: 'creative:room:clips', mode: 'synthetic', live_registration: false } }, 'Exact footage and range selected for the synthetic CLIPS handoff.', ['animatic']);
    trimTeaser();
    put('teaser-captions', 'teaser.vtt', Buffer.from('WEBVTT\n\n00:00.000 --> 00:03.000\nSynthetic restored stone panel; the green marker moves along the lower border. No audio.\n'), { media_type: 'text/vtt', duration_ms: 3000, description: 'Descriptive captions for the silent synthetic teaser.', causal_inputs: [ref('teaser')] });
    document('final-review', 'final-review.json', { mode: 'fixture', decision_id: 'creative:review:final', actor_id: 'creative:human:commissioner', candidate: ref('teaser'), decision: 'accept', reason: 'The selected range is within the approved footage and the restored frame remains traceable.', payment_status: 'unsettled' }, 'Accepted work and unsettled payment intentionally coexist.', ['teaser', 'footage-selection']);
    document('accounting', 'accounting.json', { mode: 'fixture', unit: 'fixture-credit', scale: 0, opening_budget_atomic: '30', obligations: [{ original_id: 'creative:original:restoration', accrued_atomic: '8', settled_atomic: '0' }, { original_id: 'creative:original:coverage-audit', accrued_atomic: '2', settled_atomic: '0' }, { original_id: 'creative:original:clips', accrued_atomic: '5', settled_atomic: '0' }], remaining_budget_atomic: '15', settlement: 'unsettled', custody: 'not_applicable', production_value: false }, 'Exact-unit synthetic cost observations; no real money or settlement.', ['restoration-contribution', 'coverage-audit', 'teaser']);
    const frozen = ['edit-mask', 'corrected-master'];
    document('method-release', 'method-release.json', { mode: 'fixture', release_id: 'creative:method:restoration:v1', algorithm: 'binary-mask-frozen-patch-v1', objects: frozen.map((id,i)=>({role:i===0?'mask':'patch',...ref(id)})), origin_contribution: ref('restoration-contribution'), inherited_authority: [], live_source_access_required: false, permitted_transformations: ['inspect', 'copy', 'derive'], license: 'Apache-2.0', evaluation_scope: 'Reapply this accepted patch to the bundled synthetic input. No general restoration-quality claim.' }, 'Frozen self-contained patch recipe; imports no credentials, grants or live authority.', ['restoration-contribution', ...frozen]);
    document('evaluation', 'evaluation.json', { mode: 'fixture', evaluation_id: 'creative:evaluation:import', destination_room_id: 'creative:room:method-destination', new_original_id: 'creative:original:import-evaluation', source_live_access: 'severed', method: ref('method-release'), input: ref('source-frame'), expected_output: ref('corrected-master'), inherited_authority: [], outcome: 'expected_pass', actual_execution: 'check-creative-fixture.mjs executes the local frozen patch and verifies the resulting PNG digest' }, 'Local method import evaluation with severed live source access.', ['method-release', 'source-frame']);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  const ffmpeg = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).stdout.split('\n')[0];
  const manifest = { schema_version: 'creative-corpus/1', mode: 'fixture', license: 'Apache-2.0', source: 'Procedural synthetic fixture; no external media, network service, paid model, production key or real participant.', generator: { path: 'generate-corpus.mjs', node: process.version, ffmpeg, reproducibility: 'PNG/JSON bytes are deterministic. WebM bytes are deterministic with the recorded FFmpeg/libvpx toolchain; verify manifest changes for a different encoder.' }, artifacts };
  writeFileSync(join(output, 'corpus.json'), json(manifest));
  return manifest;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes('--write')) throw new Error('Explicit --write is required to regenerate committed fixture bytes and hashes.');
  const outIndex = process.argv.indexOf('--output');
  const manifest = generateCorpus(outIndex < 0 ? root : process.argv[outIndex + 1]);
  process.stdout.write(`${JSON.stringify({ mode: 'fixture', artifacts: manifest.artifacts.length, bytes: manifest.artifacts.reduce((n, a) => n + a.bytes, 0) })}\n`);
}

// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Operator-selected design states live in memory. No access to project snapshots or application APIs.
export const states = ['active','inactive','error'];
export const modeTitle = {active:'Active', inactive:'Inactive', error:'Error'};
const resting = new Set(['EARWORM-20','LIVERY-83','HALFROLL-11','DOGEAR-13','SPLITTIME-70','SHOEBOX-36']);
const faults = new Set(['FLIGHTCASE-63','PINCH-52','KERF-82']);
export const tour = new Set(['GRAIN-02','SPLICE-01','DERMIS-05','CHIMERA-00','RUSHES-03',
  'HOTMIC-15','GLOSS-47','SIXTOP-56','FOURTRACK-17','SWITCHYARD-76','SIGHTLINE-73',
  'FLIGHTCASE-63','CURBSIDE-88','DRUMHOUR-55','ODDLIGHT-99','PRESSBOX-74','TIEBREAK-97']);

export function makePreview(rooms, reduceMotion=false) {
  const values = new Map();
  const preview = {
    state:id=>values.get(id),
    set(ids,state) {
      if (!states.includes(state) || !ids.every(id=>values.has(id))) throw Error('Invalid preview selection');
      for (const id of ids) values.set(id,state);
      this.enabled=true;
    },
    reset() {
      for (const {id} of rooms) values.set(id,faults.has(id)?'error':resting.has(id)?'inactive':'active');
      Object.assign(this,{enabled:true, engraving:true, glass:true, lamps:true, cables:true, beams:true,
        paused:reduceMotion, full:false, backbone:false, speed:1});
    },
  };
  preview.reset();
  return preview;
}

export function signalState(preview,edge) {
  if (!preview.enabled || !preview.cables) return 'off';
  const ends=[preview.state(edge.from),preview.state(edge.to)];
  if (ends.includes('error')) return 'error';
  return ends.every(s=>s==='active') ? 'active' : 'inactive';
}

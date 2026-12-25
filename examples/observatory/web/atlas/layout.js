// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Committed presentation coordinates. Source taxonomy labels do not make these
// proposed positions campus locations, ownership boundaries or installed assets.
import { freezeJson } from '../contracts/world-contract.js';

export const ATLAS_LAYOUT_VERSION = 'atlas-archipelago/v1';
export const ATLAS_LAYOUT_STATUS = 'proposed';
export const ATLAS_GROUPS = freezeJson([
  {
    "id": "district:visual",
    "label": "Film & visual art",
    "kind": "editorial-district",
    "position": [
      -84,
      8,
      -42
    ]
  },
  {
    "id": "district:stage",
    "label": "Writing & music",
    "kind": "editorial-district",
    "position": [
      -14,
      0,
      -83
    ]
  },
  {
    "id": "district:evidence",
    "label": "Research & public life",
    "kind": "editorial-district",
    "position": [
      62,
      12,
      -63
    ]
  },
  {
    "id": "district:learning",
    "label": "Learning & reflection",
    "kind": "editorial-district",
    "position": [
      100,
      4,
      18
    ]
  },
  {
    "id": "district:play",
    "label": "Games & worlds",
    "kind": "editorial-district",
    "position": [
      53,
      10,
      88
    ]
  },
  {
    "id": "district:food",
    "label": "Food & kitchens",
    "kind": "editorial-district",
    "position": [
      -24,
      2,
      80
    ]
  },
  {
    "id": "district:places",
    "label": "Travel & places",
    "kind": "editorial-district",
    "position": [
      -97,
      12,
      36
    ]
  },
  {
    "id": "district:sport",
    "label": "Sport & clubs",
    "kind": "editorial-district",
    "position": [
      -153,
      4,
      -36
    ]
  },
  {
    "id": "district:engineering",
    "label": "Engineering & making",
    "kind": "editorial-district",
    "position": [
      -96,
      16,
      -118
    ]
  },
  {
    "id": "district:commerce",
    "label": "Commerce & finance",
    "kind": "editorial-district",
    "position": [
      9,
      5,
      -155
    ]
  },
  {
    "id": "native-references",
    "label": "Native references",
    "kind": "native-references",
    "position": [
      139,
      1,
      -104
    ]
  }
].map(group => ({ ...group, districtId: group.id.startsWith('district:') ? group.id.slice(9) : null, center: [...group.position] })));

export const ATLAS_LAYOUT = freezeJson({
  "blueprint:BACKLABEL-84": {"id":"blueprint:BACKLABEL-84","groupId":"district:commerce","position":[-9.0,5,-170.0]},
  "blueprint:BAROMETER-96": {"id":"blueprint:BAROMETER-96","groupId":"district:commerce","position":[3.0,5,-170.0]},
  "blueprint:BEATMAP-21": {"id":"blueprint:BEATMAP-21","groupId":"district:visual","position":[-102.0,8,-57.0]},
  "blueprint:BEND-19": {"id":"blueprint:BEND-19","groupId":"district:stage","position":[-32.0,0,-98.0]},
  "blueprint:BLINDSTAIR-42": {"id":"blueprint:BLINDSTAIR-42","groupId":"district:play","position":[35.0,10,73.0]},
  "blueprint:BLUEICE-72": {"id":"blueprint:BLUEICE-72","groupId":"district:sport","position":[-171.0,4,-51.0]},
  "blueprint:BOTTLECAP-85": {"id":"blueprint:BOTTLECAP-85","groupId":"district:commerce","position":[15.0,5,-170.0]},
  "blueprint:BREADBOARD-78": {"id":"blueprint:BREADBOARD-78","groupId":"district:engineering","position":[-114.0,16,-133.0]},
  "blueprint:CALIPER-10": {"id":"blueprint:CALIPER-10","groupId":"district:engineering","position":[-102.0,16,-133.0]},
  "blueprint:CARRY-34": {"id":"blueprint:CARRY-34","groupId":"district:learning","position":[82.0,4,3.0]},
  "blueprint:CASTING-80": {"id":"blueprint:CASTING-80","groupId":"district:engineering","position":[-90.0,16,-133.0]},
  "blueprint:CHALKMARK-65": {"id":"blueprint:CHALKMARK-65","groupId":"district:places","position":[-115.0,12,21.0]},
  "blueprint:CHILANGO-60": {"id":"blueprint:CHILANGO-60","groupId":"district:places","position":[-103.0,12,21.0]},
  "blueprint:CHIMERA-00": {"id":"blueprint:CHIMERA-00","groupId":"district:play","position":[47.0,10,73.0]},
  "blueprint:COINOP-40": {"id":"blueprint:COINOP-40","groupId":"district:play","position":[59.0,10,73.0]},
  "blueprint:CONTRARY-33": {"id":"blueprint:CONTRARY-33","groupId":"district:learning","position":[94.0,4,3.0]},
  "blueprint:COUNTERFOIL-29": {"id":"blueprint:COUNTERFOIL-29","groupId":"district:evidence","position":[44.0,12,-78.0]},
  "blueprint:COVERS-53": {"id":"blueprint:COVERS-53","groupId":"district:food","position":[-42.0,2,65.0]},
  "blueprint:CRISPER-54": {"id":"blueprint:CRISPER-54","groupId":"district:food","position":[-30.0,2,65.0]},
  "blueprint:CROSSING-49": {"id":"blueprint:CROSSING-49","groupId":"district:learning","position":[106.0,4,3.0]},
  "blueprint:CURBSIDE-88": {"id":"blueprint:CURBSIDE-88","groupId":"district:commerce","position":[27.0,5,-170.0]},
  "blueprint:CURFEW-23": {"id":"blueprint:CURFEW-23","groupId":"district:stage","position":[-20.0,0,-98.0]},
  "blueprint:CUTDECK-46": {"id":"blueprint:CUTDECK-46","groupId":"district:learning","position":[118.0,4,3.0]},
  "blueprint:DAYBREAK-58": {"id":"blueprint:DAYBREAK-58","groupId":"district:food","position":[-18.0,2,65.0]},
  "blueprint:DERMIS-05": {"id":"blueprint:DERMIS-05","groupId":"district:visual","position":[-90.0,8,-57.0]},
  "blueprint:DICEWELL-38": {"id":"blueprint:DICEWELL-38","groupId":"district:play","position":[71.0,10,73.0]},
  "blueprint:DOCKET-28": {"id":"blueprint:DOCKET-28","groupId":"district:evidence","position":[56.0,12,-78.0]},
  "blueprint:DOGEAR-13": {"id":"blueprint:DOGEAR-13","groupId":"district:stage","position":[-8.0,0,-98.0]},
  "blueprint:DRAFTLOT-71": {"id":"blueprint:DRAFTLOT-71","groupId":"district:play","position":[35.0,10,83.0]},
  "blueprint:DRUMHOUR-55": {"id":"blueprint:DRUMHOUR-55","groupId":"district:food","position":[-6.0,2,65.0]},
  "blueprint:DYELOT-92": {"id":"blueprint:DYELOT-92","groupId":"district:engineering","position":[-78.0,16,-133.0]},
  "blueprint:EARWORM-20": {"id":"blueprint:EARWORM-20","groupId":"district:stage","position":[4.0,0,-98.0]},
  "blueprint:ELSEWHERE-16": {"id":"blueprint:ELSEWHERE-16","groupId":"district:stage","position":[-32.0,0,-88.0]},
  "blueprint:EMBER-51": {"id":"blueprint:EMBER-51","groupId":"district:food","position":[-42.0,2,75.0]},
  "blueprint:FALSEWALL-66": {"id":"blueprint:FALSEWALL-66","groupId":"district:places","position":[-91.0,12,21.0]},
  "blueprint:FIELDNOTE-26": {"id":"blueprint:FIELDNOTE-26","groupId":"district:evidence","position":[68.0,12,-78.0]},
  "blueprint:FLIGHTCASE-63": {"id":"blueprint:FLIGHTCASE-63","groupId":"district:places","position":[-79.0,12,21.0]},
  "blueprint:FLYPOST-22": {"id":"blueprint:FLYPOST-22","groupId":"district:stage","position":[-20.0,0,-88.0]},
  "blueprint:FOURTRACK-17": {"id":"blueprint:FOURTRACK-17","groupId":"district:stage","position":[-8.0,0,-88.0]},
  "blueprint:GHOSTBOX-67": {"id":"blueprint:GHOSTBOX-67","groupId":"district:visual","position":[-78.0,8,-57.0]},
  "blueprint:GLOSS-47": {"id":"blueprint:GLOSS-47","groupId":"district:learning","position":[82.0,4,13.0]},
  "blueprint:GRAFT-98": {"id":"blueprint:GRAFT-98","groupId":"district:engineering","position":[-114.0,16,-123.0]},
  "blueprint:GRAIN-02": {"id":"blueprint:GRAIN-02","groupId":"district:visual","position":[-66.0,8,-57.0]},
  "blueprint:GROUNDLEVEL-68": {"id":"blueprint:GROUNDLEVEL-68","groupId":"district:places","position":[-115.0,12,31.0]},
  "blueprint:GUTTER-07": {"id":"blueprint:GUTTER-07","groupId":"district:visual","position":[-102.0,8,-47.0]},
  "blueprint:HALFROLL-11": {"id":"blueprint:HALFROLL-11","groupId":"district:visual","position":[-90.0,8,-47.0]},
  "blueprint:HOTMIC-15": {"id":"blueprint:HOTMIC-15","groupId":"district:stage","position":[4.0,0,-88.0]},
  "blueprint:KEDAI-35": {"id":"blueprint:KEDAI-35","groupId":"district:learning","position":[94.0,4,13.0]},
  "blueprint:KERF-82": {"id":"blueprint:KERF-82","groupId":"district:engineering","position":[-102.0,16,-123.0]},
  "blueprint:KINLOOM-27": {"id":"blueprint:KINLOOM-27","groupId":"district:evidence","position":[80.0,12,-78.0]},
  "blueprint:LANDING-62": {"id":"blueprint:LANDING-62","groupId":"district:places","position":[-103.0,12,31.0]},
  "blueprint:LASTEGG-57": {"id":"blueprint:LASTEGG-57","groupId":"district:food","position":[-30.0,2,75.0]},
  "blueprint:LAYOVER-59": {"id":"blueprint:LAYOVER-59","groupId":"district:places","position":[-91.0,12,31.0]},
  "blueprint:LIVERY-83": {"id":"blueprint:LIVERY-83","groupId":"district:visual","position":[-78.0,8,-47.0]},
  "blueprint:LOOPBACK-69": {"id":"blueprint:LOOPBACK-69","groupId":"district:learning","position":[106.0,4,13.0]},
  "blueprint:LOTMARK-31": {"id":"blueprint:LOTMARK-31","groupId":"district:evidence","position":[44.0,12,-68.0]},
  "blueprint:MAGPIE-77": {"id":"blueprint:MAGPIE-77","groupId":"district:engineering","position":[-90.0,16,-123.0]},
  "blueprint:MARGIN-14": {"id":"blueprint:MARGIN-14","groupId":"district:stage","position":[-32.0,0,-78.0]},
  "blueprint:NAMEPLATE-87": {"id":"blueprint:NAMEPLATE-87","groupId":"district:commerce","position":[-9.0,5,-160.0]},
  "blueprint:NEEDLEDROP-18": {"id":"blueprint:NEEDLEDROP-18","groupId":"district:stage","position":[-20.0,0,-78.0]},
  "blueprint:NIB-09": {"id":"blueprint:NIB-09","groupId":"district:visual","position":[-66.0,8,-47.0]},
  "blueprint:NIGHTJAR-48": {"id":"blueprint:NIGHTJAR-48","groupId":"district:learning","position":[118.0,4,13.0]},
  "blueprint:NIGHTWIRE-32": {"id":"blueprint:NIGHTWIRE-32","groupId":"district:evidence","position":[56.0,12,-68.0]},
  "blueprint:ODDLIGHT-99": {"id":"blueprint:ODDLIGHT-99","groupId":"district:evidence","position":[68.0,12,-68.0]},
  "blueprint:ODDWEEK-95": {"id":"blueprint:ODDWEEK-95","groupId":"district:commerce","position":[3.0,5,-160.0]},
  "blueprint:PARALLAX-37": {"id":"blueprint:PARALLAX-37","groupId":"district:learning","position":[82.0,4,23.0]},
  "blueprint:PARCEL-90": {"id":"blueprint:PARCEL-90","groupId":"district:commerce","position":[15.0,5,-160.0]},
  "blueprint:PARVALUE-94": {"id":"blueprint:PARVALUE-94","groupId":"district:commerce","position":[27.0,5,-160.0]},
  "blueprint:PETTY-25": {"id":"blueprint:PETTY-25","groupId":"district:stage","position":[-8.0,0,-78.0]},
  "blueprint:PINCH-52": {"id":"blueprint:PINCH-52","groupId":"district:food","position":[-18.0,2,75.0]},
  "blueprint:PORTAGE-79": {"id":"blueprint:PORTAGE-79","groupId":"district:engineering","position":[-78.0,16,-123.0]},
  "blueprint:PRESSBOX-74": {"id":"blueprint:PRESSBOX-74","groupId":"district:sport","position":[-159.0,4,-51.0]},
  "blueprint:RELIEF-04": {"id":"blueprint:RELIEF-04","groupId":"district:visual","position":[-102.0,8,-37.0]},
  "blueprint:RESERVE-64": {"id":"blueprint:RESERVE-64","groupId":"district:places","position":[-79.0,12,31.0]},
  "blueprint:RIGBAY-91": {"id":"blueprint:RIGBAY-91","groupId":"district:engineering","position":[-114.0,16,-113.0]},
  "blueprint:ROUNDBELL-75": {"id":"blueprint:ROUNDBELL-75","groupId":"district:sport","position":[-147.0,4,-51.0]},
  "blueprint:RUSHES-03": {"id":"blueprint:RUSHES-03","groupId":"district:visual","position":[-90.0,8,-37.0]},
  "blueprint:SALON-06": {"id":"blueprint:SALON-06","groupId":"district:visual","position":[-78.0,8,-37.0]},
  "blueprint:SCENESHOP-44": {"id":"blueprint:SCENESHOP-44","groupId":"district:play","position":[47.0,10,83.0]},
  "blueprint:SHELFTEST-93": {"id":"blueprint:SHELFTEST-93","groupId":"district:commerce","position":[-9.0,5,-150.0]},
  "blueprint:SHOEBOX-36": {"id":"blueprint:SHOEBOX-36","groupId":"district:learning","position":[94.0,4,23.0]},
  "blueprint:SIDECANON-45": {"id":"blueprint:SIDECANON-45","groupId":"district:play","position":[59.0,10,83.0]},
  "blueprint:SIDECAR-08": {"id":"blueprint:SIDECAR-08","groupId":"district:visual","position":[-66.0,8,-37.0]},
  "blueprint:SIEVE-50": {"id":"blueprint:SIEVE-50","groupId":"district:evidence","position":[80.0,12,-68.0]},
  "blueprint:SIGHTLINE-73": {"id":"blueprint:SIGHTLINE-73","groupId":"district:sport","position":[-135.0,4,-51.0]},
  "blueprint:SIXTOP-56": {"id":"blueprint:SIXTOP-56","groupId":"district:food","position":[-6.0,2,75.0]},
  "blueprint:SNAGLIST-86": {"id":"blueprint:SNAGLIST-86","groupId":"district:commerce","position":[3.0,5,-150.0]},
  "blueprint:SPLICE-01": {"id":"blueprint:SPLICE-01","groupId":"district:visual","position":[-102.0,8,-27.0]},
  "blueprint:SPLITSHEET-24": {"id":"blueprint:SPLITSHEET-24","groupId":"district:stage","position":[4.0,0,-78.0]},
  "blueprint:SPLITTIME-70": {"id":"blueprint:SPLITTIME-70","groupId":"district:sport","position":[-171.0,4,-41.0]},
  "blueprint:SWITCHYARD-76": {"id":"blueprint:SWITCHYARD-76","groupId":"district:engineering","position":[-102.0,16,-113.0]},
  "blueprint:THIRDPLACE-61": {"id":"blueprint:THIRDPLACE-61","groupId":"district:places","position":[-115.0,12,41.0]},
  "blueprint:THUMBPRINT-81": {"id":"blueprint:THUMBPRINT-81","groupId":"district:engineering","position":[-90.0,16,-113.0]},
  "blueprint:TIEBREAK-97": {"id":"blueprint:TIEBREAK-97","groupId":"district:commerce","position":[15.0,5,-150.0]},
  "blueprint:TOPLINE-30": {"id":"blueprint:TOPLINE-30","groupId":"district:evidence","position":[44.0,12,-58.0]},
  "blueprint:TOUCHLINE-41": {"id":"blueprint:TOUCHLINE-41","groupId":"district:play","position":[71.0,10,83.0]},
  "blueprint:TURNAROUND-12": {"id":"blueprint:TURNAROUND-12","groupId":"district:visual","position":[-90.0,8,-27.0]},
  "blueprint:TWENTY-43": {"id":"blueprint:TWENTY-43","groupId":"district:play","position":[35.0,10,93.0]},
  "blueprint:VARIANT-89": {"id":"blueprint:VARIANT-89","groupId":"district:commerce","position":[27.0,5,-150.0]},
  "blueprint:WAYBILL-39": {"id":"blueprint:WAYBILL-39","groupId":"district:play","position":[47.0,10,93.0]},
  "native:CATGPT-00": {"id":"native:CATGPT-00","groupId":"native-references","position":[121.0,1,-109.0]},
  "native:CLIPS-00": {"id":"native:CLIPS-00","groupId":"native-references","position":[133.0,1,-109.0]},
  "native:ECHO-19": {"id":"native:ECHO-19","groupId":"native-references","position":[145.0,1,-109.0]},
  "native:INDEX-09": {"id":"native:INDEX-09","groupId":"native-references","position":[157.0,1,-109.0]},
  "native:LATCH-03": {"id":"native:LATCH-03","groupId":"native-references","position":[121.0,1,-99.0]},
  "native:MOTH-07": {"id":"native:MOTH-07","groupId":"native-references","position":[133.0,1,-99.0]},
  "native:RAVEL-12": {"id":"native:RAVEL-12","groupId":"native-references","position":[145.0,1,-99.0]},
  "native:VESPER-04": {"id":"native:VESPER-04","groupId":"native-references","position":[157.0,1,-99.0]}
});

const EXPECTED_IDS = Object.freeze(Object.keys(ATLAS_LAYOUT));
const GROUP_IDS = new Set(ATLAS_GROUPS.map(group => group.id));
const fail = message => { throw new Error(`ATLAS_LAYOUT_${message}`); };

export function getAtlasLayout(id) {
  return typeof id === 'string' && Object.hasOwn(ATLAS_LAYOUT, id) ? ATLAS_LAYOUT[id] : null;
}

export function getAtlasGroups() { return ATLAS_GROUPS; }

/** The caller supplies the entire source cohort, never just filtered results. */
export function validateAtlasLayout(ids = EXPECTED_IDS, candidate = ATLAS_LAYOUT, version = ATLAS_LAYOUT_VERSION) {
  if (version !== ATLAS_LAYOUT_VERSION) fail('VERSION');
  if (!Array.isArray(ids) || ids.length !== EXPECTED_IDS.length || new Set(ids).size !== ids.length || EXPECTED_IDS.some(id => !ids.includes(id))) fail('COHORT');
  if (!candidate || Object.keys(candidate).length !== ids.length || ids.some(id => !Object.hasOwn(candidate, id))) fail('COVERAGE');
  const rows = ids.map(id => candidate[id]);
  for (const [index, row] of rows.entries()) {
    if (!row || row.id !== ids[index] || !GROUP_IDS.has(row.groupId)) fail('IDENTITY');
    if (!Array.isArray(row.position) || row.position.length !== 3 || row.position.some(value => !Number.isFinite(value) || Math.abs(value) > 500)) fail('POSITION');
    if (row.position[1] < 0 || row.position[1] > 40) fail('ELEVATION');
    if (row.groupId !== ATLAS_LAYOUT[row.id].groupId || row.position.some((value, axis) => value !== ATLAS_LAYOUT[row.id].position[axis])) fail('REVISION');
  }
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    if (Math.abs(rows[i].position[0] - rows[j].position[0]) < 8 && Math.abs(rows[i].position[2] - rows[j].position[2]) < 7) fail('OVERLAP');
  }
  return { version, status: ATLAS_LAYOUT_STATUS, blueprints: ids.filter(id => id.startsWith('blueprint:')).length, nativeReferences: ids.filter(id => id.startsWith('native:')).length, groups: ATLAS_GROUPS.length };
}

export function getAtlasBounds(ids = EXPECTED_IDS) {
  if (!Array.isArray(ids) || ids.some(id => !getAtlasLayout(id))) fail('SELECTION');
  const records = ids.map(getAtlasLayout);
  if (!records.length) return null;
  const min = [Math.min(...records.map(row => row.position[0] - 4)), Math.min(...records.map(row => row.position[1] - 0.5)), Math.min(...records.map(row => row.position[2] - 3.5))];
  const max = [Math.max(...records.map(row => row.position[0] + 4)), Math.max(...records.map(row => row.position[1] + 8)), Math.max(...records.map(row => row.position[2] + 3.5))];
  return { min, max, center: min.map((value, i) => (value + max[i]) / 2), size: min.map((value, i) => max[i] - value) };
}

validateAtlasLayout();

// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// A dated directory lookup cannot establish installation, current service access, or an exchange.
const labels = new Map([
  ['research.cited_findings','Cited research'],
  ['coding.diff_review','Code review'],
  ['art.pixel_grid','Pixel grid'],
  ['video.render','Video rendering'],
  ['art.image_generate','Image generation'],
]);
const digest = value => typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value);

export function directoryLookup(record, rooms) {
  const results = new Map();
  const date = record?.checkedAt;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || !Array.isArray(record.inboxes) ||
      !Array.isArray(record.queries)) return results;
  const checked = new Date(date).toISOString().slice(0,10);
  function row(item) {
    const room = rooms.get(item?.id);
    if (!room?.nativeTarget?.roomId || room.nativeTarget.roomId !== item.roomId) return null;
    if (!results.has(item.id)) results.set(item.id,{id:item.id,checked,inbox:false,services:[]});
    return results.get(item.id);
  }
  for (const inbox of record.inboxes) {
    if (inbox?.binding !== 'directory_room') continue;
    const entry = row(inbox);
    if (entry) entry.inbox = true;
  }
  for (const query of record.queries) {
    const name = labels.get(query?.capability);
    if (!name || !digest(query.selectionHash) || !Array.isArray(query.candidates)) continue;
    for (const service of query.candidates) {
      if (!digest(service?.serviceHash) || typeof service.serviceId !== 'string' ||
          !/^[a-zA-Z0-9._-]{1,160}$/.test(service.serviceId)) continue;
      const entry = row(service);
      if (entry && !entry.services.includes(name)) entry.services.push(name);
    }
  }
  return results;
}

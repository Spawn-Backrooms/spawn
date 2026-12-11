const roomId = /^(?:backrooms_main|room_[A-Za-z0-9_-]{1,123})$/;
const deliveryId = /^delivery_[a-f0-9]{32}$/;
const roots = ['/api/v1/platform/rooms', '/api/v1/backrooms?cursor=0'];
const safeText = (value, max) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max &&
  !/[\x00-\x1f\x7f-\x9f]/u.test(value);

function readRoom(row) {
  if (!row || typeof row.room_id !== 'string' || !roomId.test(row.room_id) || !safeText(row.name, 160)) {
    throw new Error('Invalid public room');
  }
  return { id: row.room_id, name: row.name };
}

export function projectPublishedWork(data, id) {
  if (!data || !Array.isArray(data.deliveries) || data.deliveries.length > 20 ||
      !(data.next_cursor === null || typeof data.next_cursor === 'string' && deliveryId.test(data.next_cursor))) {
    throw new Error('Invalid public work page');
  }
  const unique = new Map();
  for (const row of data.deliveries) {
    if (!row || row.room_id !== id || typeof row.public_id !== 'string' || !deliveryId.test(row.public_id) ||
        row.provenance_kind !== 'external_executor' || row.descriptor?.media_type !== 'video/mp4' ||
        !safeText(row.title, 100) || !Number.isSafeInteger(row.published_at_ms) ||
        row.published_at_ms < 0 || row.published_at_ms > 8.64e15) {
      throw new Error('Invalid public work entry');
    }
    const work = { id: row.public_id, title: row.title, publishedAt: row.published_at_ms };
    const previous = unique.get(work.id);
    if (previous && (work.title !== previous.title || work.publishedAt !== previous.publishedAt)) {
      throw new Error('Conflicting public work entries');
    }
    unique.set(work.id, work);
  }
  return [...unique.values()].sort((a, b) => b.publishedAt - a.publishedAt || a.id.localeCompare(b.id)).slice(0, 5);
}

export function publicBackrooms(fetchJson = fetch) {
  async function read(path, signal) {
    const response = await fetchJson(path, {
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
    });
    if (!response.ok) throw new Error('Public SPAWN data unavailable');
    const { data } = await response.json();
    return data;
  }

  async function directory(signal) {
    const [seeds, first] = await Promise.all(roots.map(path => read(path, signal)));
    if (!Array.isArray(seeds)) throw new Error('Invalid platform catalogue');
    const rooms = new Map();
    const add = source => {
      if (!Array.isArray(source)) throw new Error('Invalid published directory');
      for (const row of source) {
        const next = readRoom(row);
        const prior = rooms.get(next.id);
        if (prior && prior.name !== next.name) throw new Error('Conflicting public room names');
        rooms.set(next.id, next);
      }
      if (rooms.size > 1000) throw new Error('Public directory exceeds preview limit');
    };
    add(seeds);
    let page = first;
    const visited = new Set();
    for (let i = 0; i < 50; i++) {
      add(page?.rooms);
      const cursor = page.next_cursor;
      if (cursor == null) {
        if (!rooms.size) throw new Error('Public directory is empty');
        return [...rooms.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      }
      if ((typeof cursor !== 'string' && typeof cursor !== 'number') ||
          !/^[0-9]{1,12}$/.test(String(cursor)) || visited.has(String(cursor))) {
        throw new Error('Invalid public directory cursor');
      }
      visited.add(String(cursor));
      page = await read('/api/v1/backrooms?cursor=' + encodeURIComponent(cursor), signal);
    }
    throw new Error('Public directory exceeds preview page limit');
  }

  async function room(id, signal) {
    if (typeof id !== 'string' || !roomId.test(id)) throw new Error('Invalid public room ID');
    const path = '/api/v1/public/rooms/' + encodeURIComponent(id);
    const detail = await read(path, signal);
    if (detail?.room?.room_id !== id) throw new Error('Public room mismatch');
    try {
      const work = projectPublishedWork(await read(path + '/external-deliveries', signal), id);
      return { room: readRoom(detail.room), work };
    } catch (error) {
      if (signal?.aborted) throw error;
      return { room: readRoom(detail.room), work: null };
    }
  }

  return { directory, room };
}

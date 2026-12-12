import test from 'node:test';
import assert from 'node:assert/strict';
import { publicBackrooms, projectPublishedWork } from '../web/adapters/public-backrooms.js';

const row = { room_id: 'room_test', name: 'Test room', agents: [{ secret: 'not projected' }] };
const entry = { public_id: 'delivery_' + 'b'.repeat(32), room_id: row.room_id, title: 'Published video',
  published_at_ms: 1, provenance_kind: 'external_executor', descriptor: { media_type: 'video/mp4' },
  message_id: 'not projected' };
const page = (deliveries = [entry]) => ({ deliveries, next_cursor: null });
const response = (data, status = 200) => new Response(JSON.stringify({ data }), { status });

test('joins canonical IDs across both public lists and follows pages', async () => {
  const api = publicBackrooms(async (path, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    if (path.endsWith('/platform/rooms')) return response([row]);
    if (path.endsWith('=0')) return response({ rooms: [row], next_cursor: 1 });
    assert.ok(path.endsWith('=1'));
    return response({ rooms: [{ room_id: 'room_other', name: 'Other' }], next_cursor: null });
  });
  assert.deepEqual(await api.directory(), [{ id: 'room_other', name: 'Other' }, { id: row.room_id, name: row.name }]);
});

test('never turns a missing public source or repeated cursor into complete coverage', async () => {
  const unreachable = publicBackrooms(path => response([], path.includes('backrooms?') ? 503 : 200));
  await assert.rejects(unreachable.directory(), /unavailable/);
  const loop = publicBackrooms(path => path.endsWith('/platform/rooms') ? response([row]) :
    response({ rooms: [], next_cursor: 1 }));
  await assert.rejects(loop.directory(), /cursor/);
});

test('projects and deduplicates public work without exposing other fields', () => {
  assert.deepEqual(projectPublishedWork(page([entry, entry]), row.room_id),
    [{ id: entry.public_id, title: entry.title, publishedAt: 1 }]);
  assert.throws(() => projectPublishedWork(page([entry, { ...entry, title: 'Changed' }]), row.room_id), /Conflicting/);
  assert.throws(() => projectPublishedWork(page([{ ...entry, room_id: 'room_other' }]), row.room_id), /Invalid/);
});

test('a later empty projection removes a previously published item', async () => {
  let published = true;
  const api = publicBackrooms(path => path.endsWith('/external-deliveries') ?
    response(page(published ? [entry] : [])) : response({ room: row }));
  assert.equal((await api.room(row.room_id)).work.length, 1);
  published = false;
  assert.deepEqual((await api.room(row.room_id)).work, []);
});

test('a withdrawn room stops before the work request; work denial is not empty success', async () => {
  let requests = 0;
  const withdrawn = publicBackrooms(() => { requests++; return response(null, 404); });
  await assert.rejects(withdrawn.room(row.room_id), /unavailable/);
  assert.equal(requests, 1);
  const denied = publicBackrooms(path => path.endsWith('/external-deliveries') ?
    response(null, 403) : response({ room: row }));
  assert.equal((await denied.room(row.room_id)).work, null);
});

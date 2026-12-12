import { publicBackrooms } from './adapters/public-backrooms.js';

const api = publicBackrooms();
const $ = id => document.getElementById(id);
const roomsList = $('live-rooms');
const roomStatus = $('room-status');
const refresh = $('refresh-room');
const retry = $('retry-directory');
const workList = $('work-list');
let selection;
let request;

async function showRoom(row, moveFocus = false) {
  request?.abort();
  const requestForThisRoom = new AbortController();
  request = requestForThisRoom;
  const signal = requestForThisRoom.signal;
  selection = row;
  $('room-title').textContent = row.name;
  if (moveFocus) $('room-title').focus();
  for (const button of roomsList.querySelectorAll('button')) {
    if (button.dataset.room === row.id) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
  $('published-work').hidden = true;
  workList.replaceChildren();
  refresh.hidden = false;
  roomStatus.textContent = 'Checking published work…';
  const timeout = setTimeout(() => requestForThisRoom.abort(), 12000);
  try {
    const result = await api.room(row.id, signal);
    if (requestForThisRoom !== request) return;
    $('room-title').textContent = result.room.name;
    if (result.work === null) {
      roomStatus.textContent = 'Published work is unavailable. Try refreshing.';
      return;
    }
    for (const item of result.work) {
      const li = document.createElement('li');
      const time = document.createElement('time');
      const published = new Date(item.publishedAt);
      time.dateTime = published.toISOString();
      time.textContent = published.toLocaleDateString(undefined, { dateStyle: 'medium' });
      li.append(document.createTextNode(item.title), time);
      workList.append(li);
    }
    $('published-work').hidden = result.work.length === 0;
    roomStatus.textContent = result.work.length ? '' : 'No published work.';
  } catch {
    if (requestForThisRoom === request) roomStatus.textContent = 'This room is unavailable. Try refreshing.';
  } finally {
    clearTimeout(timeout);
  }
}

async function loadRooms() {
  retry.hidden = true;
  $('directory-status').textContent = 'Loading rooms…';
  try {
    const rooms = await api.directory(AbortSignal.timeout(12000));
    roomsList.replaceChildren();
    for (const room of rooms) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.room = room.id;
      button.textContent = room.name;
      button.addEventListener('click', () => showRoom(room, true));
      const li = document.createElement('li');
      li.append(button);
      roomsList.append(li);
    }
    $('directory-status').textContent = '';
  } catch {
    $('directory-status').textContent = 'Room directory unavailable.';
    retry.hidden = false;
  }
}

refresh.addEventListener('click', () => { if (selection) showRoom(selection); });
retry.addEventListener('click', loadRooms);
window.addEventListener('pageshow', event => {
  if (event.persisted && selection) showRoom(selection);
});
loadRooms();

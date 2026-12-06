// The side panel (a bottom sheet on phones): the list or one participant's
// details, the status badge and the notice. render() redraws all of it.
import {
  $,
  cfg,
  isEnded,
  loading,
  selectedRider,
  state,
  T,
} from './context.js';
import { renderDetail, renderRecord } from './details.js';
import { fmtAgo, fmtDuration, fmtKm, fmtTime } from './format.js';
import { renderList } from './list.js';
import {
  centerOnRider,
  drawTrack,
  renderCheckpoints,
  renderMarker,
  setFollow,
} from './map.js';
import { renderRewind } from './rewind.js';
import { summary } from './summary.js';

// Collapsible details on narrow screens, remembered per viewer.
const PANEL_KEY = 'panelCollapsed';
const panel = document.querySelector('.panel');

function setCollapsed(collapsed) {
  panel.classList.toggle('collapsed', collapsed);
  $('panel-toggle').setAttribute('aria-expanded', String(!collapsed));
  renderToggleLabel();
  try {
    localStorage.setItem(PANEL_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage blocked: don't remember.
  }
}

// "Show details" for a participant, "Show participants" for the list.
function renderToggleLabel() {
  const collapsed = panel.classList.contains('collapsed');
  const list = !selectedRider();
  const [forList, forDetails] = collapsed
    ? [T.showParticipants, T.showDetails]
    : [T.hideParticipants, T.hideDetails];
  $('panel-toggle-label').textContent = list ? forList : forDetails;
}

$('panel-toggle').addEventListener('click', () =>
  setCollapsed(!panel.classList.contains('collapsed')),
);

// Back to everyone; on a phone with the panel collapsed, open it so the list shows.
$('back').addEventListener('click', () => {
  if (panel.classList.contains('collapsed')) {
    setCollapsed(false);
  }
  select(null);
});

export function initPanel() {
  let startCollapsed = false;
  try {
    startCollapsed = localStorage.getItem(PANEL_KEY) === '1';
  } catch {
    // Storage blocked: start expanded.
  }
  setCollapsed(startCollapsed);
}

// Shows one participant's details, or the list (id null).
export function select(id) {
  state.selected = id;
  const r = state.riders.find((q) => q.id === id);
  if (r) {
    r.visible = true;
  }
  const url = new URL(location.href);
  if (id) {
    url.searchParams.set('participant', id);
  } else {
    url.searchParams.delete('participant');
  }
  history.replaceState(null, '', url);
  // A participant is followed from the start; the list isn't.
  setFollow(!!id);
  drawTrack();
  render();
  centerOnRider(true);
}

export function render() {
  const sums = new Map(state.riders.map((r) => [r, summary(r)]));
  const sel = selectedRider();
  const now = state.rewindT ?? Date.now();

  const anyActive = [...sums.values()].some(
    (s) => s.last && !s.over && !s.stale,
  );
  for (const [r, s] of sums) {
    renderMarker(r, s, sel, anyActive);
  }
  if (state.cp) {
    renderCheckpoints(sel, sel && sums.get(sel));
  }

  const single = state.riders.length === 1;
  $('list-view').hidden = !!sel;
  $('detail-head').hidden = !sel;
  $('back').hidden = single;
  $('progress').hidden = !sel;
  $('stats').hidden = !sel;
  renderToggleLabel();
  if (sel) {
    $('rider-name').textContent = sel.name;
    renderMeta(sel);
    renderLinks(sel);
    renderDetail(sel, sums.get(sel));
  } else {
    renderList(sums);
    renderRecord(null);
  }
  renderNotice(sums, sel, now);
  renderRewind();
}

// The selected participant's start number and riding partner, under their
// name. A pair that is another participant's id links to them.
let metaShown = null;
function renderMeta(r) {
  const mate = state.riders.find((q) => q.id === r.pair && q !== r);
  const key = JSON.stringify([r.id, r.number, r.pair, mate?.name, T.pair]);
  if (key === metaShown) {
    return;
  }
  metaShown = key;
  const el = $('rider-meta');
  const parts = [];
  if (r.number) {
    parts.push([`#${r.number}`]);
  }
  if (r.pair) {
    let who = r.pair;
    if (mate) {
      who = document.createElement('button');
      who.type = 'button';
      who.className = 'pair-link';
      who.textContent = mate.name;
      who.addEventListener('click', () => select(mate.id));
    }
    parts.push([`${T.pair}: `, who]);
  }
  el.replaceChildren(...parts.flatMap((p, i) => (i ? [' · ', ...p] : p)));
  el.hidden = !parts.length;
}

// Sites known by their address, so a link needn't carry a label.
const SITES = [
  ['strava.com', 'Strava'],
  ['instagram.com', 'Instagram'],
  ['facebook.com', 'Facebook'],
  ['threads.net', 'Threads'],
  ['threads.com', 'Threads'],
  ['bsky.app', 'Bluesky'],
  ['x.com', 'X'],
  ['twitter.com', 'X'],
  ['youtube.com', 'YouTube'],
  ['youtu.be', 'YouTube'],
  ['tiktok.com', 'TikTok'],
  ['komoot.com', 'Komoot'],
  ['connect.garmin.com', 'Garmin Connect'],
  ['ridewithgps.com', 'Ride with GPS'],
];

export function linkLabel({ url, label }) {
  if (label) {
    return label;
  }
  const host = new URL(url).hostname.replace(/^www\./, '');
  const site = SITES.find(([d]) => host === d || host.endsWith(`.${d}`));
  return site ? site[1] : host;
}

// The selected participant's links (social media etc.), under their name.
let linksShown = null;
function renderLinks(r) {
  const key = JSON.stringify([r.id, r.links]);
  if (key === linksShown) {
    return;
  }
  linksShown = key;
  const ul = $('rider-links');
  const links = r.links.filter((l) => /^https?:/.test(l.url));
  ul.replaceChildren(
    ...links.map((l) => {
      const a = document.createElement('a');
      a.href = l.url;
      a.rel = 'noreferrer';
      a.textContent = linkLabel(l);
      const li = document.createElement('li');
      li.append(a);
      return li;
    }),
  );
  ul.hidden = !links.length;
}

function renderNotice(sums, sel, now) {
  const n = notice(sums, sel, now);
  const { text, kind = 'warn' } =
    typeof n === 'string' ? { text: n } : (n ?? {});
  const el = $('notice');
  el.hidden = !text;
  el.className = `notice ${kind}`;
  if (text) {
    el.textContent = text;
  }
}

// The notice above the stats: null, a warning's text, or { text, kind: 'err' }.
function notice(sums, sel, now) {
  if (loading()) {
    return null;
  }
  const s = sel ? sums.get(sel) : null;
  const offRoute =
    s?.last && !s.stale && s.last.offRoute && Number.isFinite(s.last.offBy)
      ? T.offRoute(fmtKm(s.last.offBy, 1))
      : null;
  // Rewound: only what was true at that moment, without live advice.
  if (state.rewindT != null) {
    return offRoute;
  }
  if (state.failures > 0 && now - state.lastFetchOk > cfg.pollSeconds * 2000) {
    return {
      kind: 'err',
      text: state.lastFetchOk
        ? T.serverDown(fmtAgo(now - state.lastFetchOk))
        : T.serverDownNoData,
    };
  }
  const start = sel ? sel.rideStart : state.eventStart;
  if (now < start) {
    return T.startsAt(fmtTime(start), fmtDuration(start - now));
  }
  if (!s) {
    const anyPosition = [...sums.values()].some((q) => q.last);
    return state.riders.length && !anyPosition && !isEnded(now)
      ? T.waitingFirst
      : null;
  }
  if (s.over) {
    return null;
  }
  if (!s.last) {
    return T.waitingFirst;
  }
  if (s.stale) {
    return T.noSignal(fmtDuration(s.age));
  }
  return offRoute;
}

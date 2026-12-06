// The participant list: order, search and showing riders on the map.
import { $, loading, state, T } from './context.js';
import { fmtAgo, fmtKm, fmtTime } from './format.js';
import { drawTrack } from './map.js';
import { render, select } from './panel.js';
import { shareText, standing } from './summary.js';

// List order, remembered per viewer: 'standing' (checkpoints reached, then who
// reached the last first; in other events the same as distance), 'distance'
// (furthest first), 'name' or 'number'.
const SORT_KEY = 'participantSort';
let sortBy = 'standing';
try {
  const saved = localStorage.getItem(SORT_KEY);
  if (['standing', 'distance', 'name', 'number'].includes(saved)) {
    sortBy = saved;
  }
} catch {
  // Storage blocked: by standing.
}
const nameOrder = new Intl.Collator(T.locale);
// Numbers in numeric order: "9" before "10".
const numberOrder = new Intl.Collator(T.locale, { numeric: true });

// By start number; those without one last.
function byNumber(ra, rb) {
  if (!ra.number || !rb.number) {
    return !ra.number - !rb.number;
  }
  return numberOrder.compare(ra.number, rb.number);
}

function setSort(by) {
  sortBy = by;
  for (const btn of document.querySelectorAll('#sort-menu [data-sort]')) {
    if (btn.dataset.sort === by) {
      btn.setAttribute('aria-current', 'true');
    } else {
      btn.removeAttribute('aria-current');
    }
  }
  try {
    localStorage.setItem(SORT_KEY, by);
  } catch {
    // Storage blocked: don't remember.
  }
}

for (const btn of document.querySelectorAll('#sort-menu [data-sort]')) {
  btn.addEventListener('click', () => {
    setSort(btn.dataset.sort);
    $('sort-menu').open = false;
    render();
  });
}
setSort(sortBy);

// Shows or hides riders on the map; the list keeps them all.
function setVisible(riders, on) {
  for (const r of riders) {
    r.visible = on;
  }
  drawTrack();
  render();
}

// Names compared without case or accents, e.g. "ahlstrom" finds "Åhlström".
const fold = (text) =>
  text
    .toLocaleLowerCase(T.locale)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

// The participants the search matches (everyone without a search).
function matching() {
  const q = fold($('search').value.trim());
  return state.riders.filter(
    (r) =>
      !q ||
      fold(r.name).includes(q) ||
      fold(r.number ?? '') === q.replace(/^#/, ''),
  );
}

$('search').addEventListener('input', () => render());

// Shows or hides everyone the search matches.
$('toggle-all').addEventListener('change', (e) =>
  setVisible(matching(), e.target.checked),
);

// Everyone with the distance ridden: by standing, distance, name or number.
export function renderList(sums) {
  // Standing is offered only when there are checkpoints to reach, and number
  // only when someone has one; otherwise those choices show as by distance.
  const ranked = !!state.cp?.required;
  const numbered = state.riders.some((r) => r.number);
  $('sort-standing').parentElement.hidden = !ranked;
  $('sort-number').parentElement.hidden = !numbered;
  let by = sortBy;
  if ((by === 'standing' && !ranked) || (by === 'number' && !numbered)) {
    by = 'distance';
  }
  $('sort-current').textContent = document.querySelector(
    `#sort-menu [data-sort="${by}"]`,
  ).textContent;
  const list = $('participants');
  const order = [...sums.entries()].sort(([ra, a], [rb, b]) => {
    if (by === 'name') {
      return nameOrder.compare(ra.name, rb.name);
    }
    if (by === 'number') {
      return byNumber(ra, rb) || nameOrder.compare(ra.name, rb.name);
    }
    if (by === 'standing') {
      return standing(a, b) || nameOrder.compare(ra.name, rb.name);
    }
    return b.done - a.done || nameOrder.compare(ra.name, rb.name);
  });
  for (const [r, s] of order) {
    if (!r.row) {
      const li = document.createElement('li');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'vis';
      check.addEventListener('change', () => setVisible([r], check.checked));
      r.check = check;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'participant';
      btn.innerHTML =
        '<span class="p-main"><span class="p-num muted"></span><span class="p-name"></span>' +
        '<span class="p-state sr-only"></span>' +
        '<span class="p-note muted"></span></span>' +
        '<span class="p-dist"><strong></strong><small> km</small></span>';
      btn.addEventListener('click', () => select(r.id));
      li.append(check, btn);
      r.row = btn;
    }
    const { row } = r;
    row.style.setProperty('--c', r.color);
    r.check.style.setProperty('--c', r.color);
    r.check.checked = r.visible;
    r.check.setAttribute('aria-label', T.showOnMap(r.name));
    row.parentElement.classList.toggle('off', !r.visible);
    row.querySelector('.p-name').textContent = r.name;
    row.querySelector('.p-num').textContent = r.number ? `#${r.number}` : '';
    row.querySelector('.p-dist strong').textContent = s.last
      ? fmtKm(s.done)
      : '–';
    row.querySelector('.p-note').textContent = participantNote(s);
    // Finished or ended shows as the name's colour; the words are for screen
    // readers and the tooltip.
    const over = overText(s);
    row.classList.toggle('finished', !!(s.finished && s.ref));
    row.classList.toggle('ended', !!s.ended && !s.finished);
    row.querySelector('.p-state').textContent = over ? `, ${over}` : '';
    row.querySelector('.p-name').title = over;
  }
  const shown = matching();
  for (const r of state.riders) {
    r.row.parentElement.hidden = !shown.includes(r);
  }
  $('no-matches').hidden = shown.length > 0;
  const visible = shown.filter((r) => r.visible).length;
  $('toggle-all').disabled = !shown.length;
  $('toggle-all').checked = visible > 0 && visible === shown.length;
  $('toggle-all').indeterminate = visible > 0 && visible < shown.length;
  // Reorder only when the order changed.
  const rows = order.map(([r]) => r.row.parentElement);
  if (rows.some((li, i) => list.children[i] !== li)) {
    list.replaceChildren(...rows);
  }
}

// "Finished Tue 00.14" or "Ended", or nothing while riding.
function overText(s) {
  if (s.finished && s.ref) {
    return T.finishedAt(fmtTime(s.ref.t));
  }
  return s.ended && s.last ? T.statusEnded : '';
}

function participantNote(s) {
  if (loading()) {
    return '';
  }
  const pct = shareText(s);
  const note = (...parts) => parts.filter(Boolean).join(' · ');
  if (s.finished && s.ref) {
    return pct;
  }
  if (!s.last) {
    return T.noPositions;
  }
  if (s.ended) {
    return pct;
  }
  if (!s.v.live) {
    return pct ?? '';
  }
  if (s.stale) {
    return note(pct, `${T.statusNoSignal} ${fmtAgo(s.age)}`);
  }
  return note(pct, fmtAgo(s.age));
}

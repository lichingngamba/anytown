// The page: reads the controls, asks the workers for posters and shows them.

import { hire, why } from './ask.js';
import { buildControls, choice, sliderToEye, syncControls, unbroken, zoomToFov } from './controls.js';
import { makeFinder } from './finder.js';
import { FORMATS, layout, whereLine, wordsFor } from './formats.js';
import { travel, viewsFor, windName } from './geo.js';
import { fromLink, toLink } from './link.js';
import { ownFile } from './load.js';
import { PALETTES } from './palettes.js';
import { isSure } from './search.js';
import { SKIES } from './sky.js';
import { Stage } from './stage.js';
import { makeTakeHome } from './takehome.js';

const $ = id => document.getElementById(id);
const stage = new Stage($('picture'));
const engine = hire('./worker.js');
const search = hire('./towns.js');
const START = { palette: 'dusk', sky: 'bands' }; // for people who have not chosen any colours yet
const HINT = 'Drag the picture to look around.';
const LOADING = 'Loading the list of towns';
const NO_LIST = 'The list of towns could not be loaded. Please reload the page.';
const phone = matchMedia('(max-width: 860px)'); // the poster and the controls stand below each other
const state = {
  town: null,
  spot: null,
  words: { title: '', caption: '', where: true },
  ...START,
  format: 'poster',
  peaks: false,
};

let live = false; // false while the ready-made example is on show
let chosen = false; // true once people have chosen colours or a sky themselves
let turned = false; // true once they know that the picture can be turned
let examples = [];
let turn = 0; // counts requests; answers to older ones are thrown away
let shown = -1; // the request whose finished picture is on show
let pushes = true; // false if the poster on its way must not become a new entry of the back button
let views = [];
let explored = null; // places to stand, and the town they were worked out for
let picked = {};
let ideas = []; // hand-picked places to stand, and towns for "Surprise me"

/* ---------- drawing ---------- */

const words = () => ({
  title: state.words.title,
  caption: state.words.caption,
  details: state.words.where && state.spot ? whereLine(state.spot) : '',
  credit: true,
});
const order = more => ({
  spot: state.spot,
  format: layout(state.format, state.words),
  palette: state.palette,
  sky: state.sky,
  peaks: state.peaks,
  words: words(),
  width: stage.pixels,
  ...more,
});
const known = () => (explored === state.town ? state.town : true);
/** The hand-picked places to stand. People who gave coordinates want to see that very spot. */
const handPicked = town => (town.exact ? [] : viewsFor(picked, town).map(v => ({ ...v, country: town.country })));
const popUp = answer =>
  stage.popUp({ ...answer, paper: PALETTES[state.palette].paper, edge: FORMATS[state.format].border ? 46 / 1092 : 0 });

/** Shows a message below the poster and reads it to people who use a screen reader, but not every step of a count. */
function say(text, wrong = false, aloud = true) {
  $('status').textContent = text;
  $('status').classList.toggle('wrong', wrong);
  if (aloud) $('spoken').textContent = text;
}
const progress =
  mine =>
  ({ done, all }) => {
    if (mine === turn && all) say(`Reading the map: ${done} of ${all} pieces`, false, false);
  };

/** Goes to a town: first its name on an empty poster, then a quick draft that pops up, then the finished picture. */
async function visit(place, { spot, words: given, push = true } = {}) {
  const mine = ++turn;
  const town = { ...place, spots: handPicked(place) };
  live = true;
  pushes = push;
  state.town = town;
  const usual = wordsFor(town);
  state.words = {
    title: given?.title ?? usual.title,
    caption: given?.caption ?? usual.caption,
    where: given?.where ?? state.words.where,
  };
  if (explored !== town) {
    views = [];
    explored = null;
    $('places').hidden = true;
  }
  state.spot = spot || { lat: town.lat, lon: town.lon, country: town.country, az: 0 };
  $('first').hidden = true;
  $('note').textContent = '';
  try {
    say('Looking for a good place to stand');
    syncControls(state);
    const blank = await engine('poster', order({ empty: true, words: { ...words(), details: '' } }));
    if (mine !== turn) return;
    stage.fade(blank.whole, 200);
    if (!spot && town.spots.length) state.spot = town.spots[0];
    else if (!spot) {
      await explore(town, mine);
      if (mine !== turn) return;
      state.spot = views[0];
    }
    await arrive(mine, push);
    offerPlaces();
  } catch (e) {
    fail(e, mine);
  }
}

/** Works out the best places to stand around a town. Without `mine` it does so quietly in the background. */
async function explore(town, mine) {
  const found = await engine('views', { town, fresh: !!mine }, mine && progress(mine));
  if (state.town !== town) return;
  const others = found.filter(v => !town.spots.some(c => Math.abs(((c.az - v.az + 540) % 360) - 180) < 30));
  views = [...town.spots, ...others].slice(0, 4);
  explored = town;
}

/** Shows small pictures of the other places to stand, once the poster itself is finished. */
async function offerPlaces() {
  const { town } = state;
  try {
    if (explored !== town) await explore(town);
    if (state.town === town) await showPlaces();
  } catch (e) {
    if (e.kind !== 'Dropped') console.error(e); // dropped: the reader moved on, so we try again after the next picture
  }
}

/** Shows a new view: a draft right away if we have enough for one, then the sharp picture. */
async function arrive(mine, push = false) {
  syncControls(state);
  remember(push);
  let popped = null;
  if (explored === state.town) {
    const draft = await engine('poster', order({ draft: state.town, columns: 600, sheets: true }));
    if (mine !== turn) return;
    popped = popUp(draft);
  }
  const sharp = await engine('poster', order({ fresh: true, sheets: !popped }), progress(mine));
  if (mine !== turn) return;
  if (popped) {
    await popped;
    if (mine !== turn) return;
    await stage.fade(sharp.whole, 420);
  } else await popUp(sharp);
  if (mine === turn) finished(sharp.about);
}

/** The same view in another style. */
async function restyle() {
  if (!live) goLive();
  // Without a place to stand yet, start again with the new style. All tiles that have arrived are still there.
  if (!state.spot.eye) return visit(state.town, { words: state.words, push: pushes });
  const mine = ++turn;
  syncControls(state);
  remember();
  try {
    const a = await engine('poster', order(), progress(mine));
    if (mine !== turn) return;
    await stage.fade(a.whole);
    if (mine === turn) {
      finished(a.about);
      offerPlaces();
    }
  } catch (e) {
    fail(e, mine);
  }
}

/** The example becomes a poster that can be changed. Its picture stays on show until the new one is drawn. */
function goLive() {
  live = true;
  const first = $('first');
  if (first.naturalWidth) {
    const w = stage.pixels;
    const copy = new OffscreenCanvas(w, Math.round(w / FORMATS.poster.ratio));
    copy.getContext('2d').drawImage(first, 0, 0, copy.width, copy.height);
    stage.put(copy.transferToImageBitmap());
  }
  first.hidden = true;
}

let sunSide = 1;
function finished({ count, peaks, sun }) {
  shown = turn;
  sunSide = sun;
  const {
    spot,
    town,
    words: { title },
  } = state;
  const name = title || town.name || 'here';
  const n = v => v.toLocaleString('en');
  const tall = spot.stretch > 1.01 ? `, drawn ${+(+spot.stretch).toFixed(2)} times as tall as it is` : '';
  say(`${name}, looking ${windName(spot.az)} from ${n(Math.round(spot.eye))} m above the ground${tall}`);
  $('picture').setAttribute('aria-label', `Travel poster of ${name}, looking ${windName(spot.az)}`);
  $('names').hidden = !peaks;
  if (count.sketched > 20 && count.sketched > 0.4 * count.mapped)
    $('note').innerHTML =
      `The map has ${count.mapped < 50 ? 'hardly any' : 'only some'} houses here, so ${n(count.sketched)} are sketched. <a href="https://www.openstreetmap.org/edit#map=16/${town.lat}/${town.lon}">Draw the real ones</a>`;
  else $('note').textContent = turned ? '' : HINT;
}

function fail(e, mine) {
  if (mine !== turn || e.kind === 'Dropped') return;
  console.error(e);
  say(why(e, 'Something went wrong while drawing this view. Please try another one.'), true);
}

/* ---------- looking around ---------- */

let drawing = false;
let again = false;
let settle;
let looking = -1; // the last request that came from looking around, until its sharp picture is there
/** Quick, rough pictures while you drag, then a sharp one when you stop. */
async function preview() {
  if (drawing) {
    again = true;
    return;
  }
  drawing = true;
  try {
    const { whole } = await engine(
      'poster',
      order({ draft: known(), columns: 260, width: Math.min(640, stage.pixels) }),
    );
    // Although people have moved on a little since, this keeps the picture moving.
    if (looking === turn) stage.put(whole);
    else whole.close();
  } catch {
    /* the sharp picture follows anyway */
  }
  drawing = false;
  if (again) {
    again = false;
    preview();
  }
}

function look(change) {
  if (!state.spot?.eye) return; // there is nothing to look at yet
  turned = true;
  state.spot = { ...state.spot, ...change };
  syncControls(state);
  if (!live) goLive();
  looking = ++turn;
  preview();
  clearTimeout(settle);
  settle = setTimeout(async () => {
    if (looking !== turn) return; // people have chosen something else meanwhile
    const mine = ++turn;
    looking = mine;
    try {
      remember();
      const a = await engine('poster', order({ fresh: true }), progress(mine));
      if (mine !== turn) return;
      looking = -1;
      stage.put(a.whole);
      finished(a.about);
      offerPlaces();
    } catch (e) {
      fail(e, mine);
    }
  }, 380);
}

function walk(where) {
  const { lat, lon, az } = state.spot;
  const [la, lo] = travel(
    lat,
    lon,
    az + { forward: 0, right: 90, back: 180, left: 270 }[where],
    where === 'forward' || where === 'back' ? 300 : 200,
  );
  look({ lat: +la.toFixed(5), lon: +lo.toFixed(5) });
}

/* ---------- other places to stand ---------- */

/** Small pictures of the other places to stand. */
async function showPlaces() {
  if (!views.length || explored !== state.town) return;
  const mine = turn;
  const box = $('views');
  if (box.dataset.for !== `${state.town.lat},${state.town.lon}`) {
    box.dataset.for = `${state.town.lat},${state.town.lon}`;
    box.replaceChildren(
      ...views.map((v, i) =>
        choice('view', i, unbroken(v.from || `Looking ${windName(v.az)}`), '<canvas width="2" height="3"></canvas>'),
      ),
    );
    $('places').hidden = false;
  }
  const same = views.findIndex(v => v.lat === state.spot.lat && v.lon === state.spot.lon && v.az === state.spot.az);
  document.querySelectorAll('input[name=view]').forEach((i, k) => {
    i.checked = k === same;
  });
  const style = [box.dataset.for, state.palette, state.sky].join();
  if (box.dataset.drawn === style) return;
  const canvases = box.querySelectorAll('canvas');
  for (const [i, spot] of views.entries()) {
    try {
      const { whole } = await engine('poster', {
        ...order(),
        spot,
        draft: state.town,
        columns: 260,
        width: 220,
        format: { ...layout('poster', { title: 'x' }), border: false },
        peaks: false,
        words: {},
      });
      if (mine !== turn || !canvases[i].isConnected) return;
      canvases[i].width = whole.width;
      canvases[i].height = whole.height;
      canvases[i].getContext('2d', { willReadFrequently: true }).drawImage(whole, 0, 0); // no work for the graphics card
      whole.close();
    } catch {
      return;
    }
  }
  box.dataset.drawn = style;
}

function remember(push = false) {
  const link = toLink(state);
  if (location.hash !== link) history[push ? 'pushState' : 'replaceState'](null, '', link);
}

/* ---------- going somewhere ---------- */

/** On a phone the poster may be far above or below what people just tapped. */
function bringIntoView() {
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  if (phone.matches) $('stage').scrollIntoView({ behavior, block: 'start' });
  else scrollTo({ top: 0, behavior });
}

/** Goes to a town from the list. */
function goTown({ lat, lon, country, name, region, countryName, people, own, exact }, { style = START, push } = {}) {
  if (!chosen) Object.assign(state, style);
  const words = own && { ...wordsFor({ own, name, countryName }), where: state.words.where };
  bringIntoView();
  return visit({ lat, lon, country, name, region, countryName, people, exact }, { words, push });
}

/** The first town of this name. A bigger one is there before the list of small towns has arrived. */
const townCalled = name =>
  new Promise((ok, no) => {
    search('find', name, ([t]) => isSure(t, name, true) && ok(t)).then(([t]) => ok(t), no);
  });

/** Goes to a town by its name. False if there is none. */
async function goTo(name, more) {
  const before = turn;
  const slow = setTimeout(() => turn === before && say(LOADING), 400);
  try {
    const t = await townCalled(name);
    if (turn !== before) return true; // meanwhile people have chosen something else
    if (t) {
      $('find').value = t.own || t.name;
      goTown(t, typeof more === 'function' ? more(t) : more);
      return true;
    }
    say(`No town called “${name}” in our list.`, true);
  } catch {
    if (turn === before) say(NO_LIST, true);
  } finally {
    clearTimeout(slow);
  }
  return false;
}

const any = list => list[Math.floor(Math.random() * list.length)];
/** Any famous place or pretty small town, in the colours of any example. Snow stays in cold countries. */
function surprise() {
  const names = [...ideas, ...Object.keys(picked)].filter(n => n !== `${state.town?.name},${state.town?.country}`);
  if (!names.length) return;
  goTo(any(names), t => {
    const styles = examples.map(e => e.style).filter(s => !PALETTES[s.palette].snowShift || Math.abs(t.lat) > 40);
    return { style: styles.length ? any(styles) : START };
  });
}

/** The ready-made picture that a visit begins with. It needs no map. With `quiet` the last message stays. */
function showFirst(quiet = false) {
  const [first] = examples;
  if (!first) return;
  turn++;
  live = false;
  views = [];
  explored = null;
  readLink(first.link);
  syncControls(state);
  stage.clear();
  $('first').src = 'examples/' + first.file;
  $('first').alt = `Poster of ${first.name}`;
  $('first').hidden = false;
  $('places').hidden = true;
  if (!quiet) say(`${first.name}, drawn from the map`);
  $('note').textContent = turned ? '' : HINT;
}

/* ---------- start ---------- */

function readLink(link) {
  const l = fromLink(link, { palettes: PALETTES, skies: SKIES, formats: FORMATS });
  for (const k of ['palette', 'sky', 'format']) if (l[k]) state[k] = l[k];
  state.peaks = l.peaks;
  if (l.town) {
    // The usual size is not in the link.
    Object.assign(state, { town: l.town, spot: l.spot, words: l.words, format: l.format || 'poster' });
    return l;
  }
  return l.find ? l : null;
}

function listen() {
  makeFinder({
    field: $('find'),
    list: $('found'),
    search,
    onTrouble: () => say(NO_LIST, true),
    onHint: text => {
      $('spoken').textContent = text;
    },
    onTown: goTown,
  });
  makeTakeHome({ state, say, remember, make: file => engine('file', order(file)) });
  $('panel').addEventListener('submit', e => e.preventDefault());
  $('surprise').addEventListener('click', surprise);
  $('panel').addEventListener('change', ({ target: t }) => {
    if (t.name === 'palette' || t.name === 'sky' || t.name === 'format') {
      state[t.name] = t.value;
      if (t.name !== 'format') chosen = true;
      restyle();
    } else if (t.name === 'view') {
      const mine = ++turn;
      state.spot = views[t.value];
      arrive(mine).catch(e => fail(e, mine));
    } else if (t.id === 'peaks') {
      state.peaks = t.checked;
      restyle();
    } else if (t.id === 'where') {
      state.words.where = t.checked;
      restyle();
    }
  });
  let writing;
  for (const id of ['title', 'caption'])
    $(id).addEventListener('input', () => {
      state.words[id] = $(id).value;
      clearTimeout(writing);
      writing = setTimeout(restyle, 200);
    });
  $('az').addEventListener('input', e => look({ az: +e.target.value }));
  $('zoom').addEventListener('input', e => look({ fov: +zoomToFov(+e.target.value).toFixed(1) }));
  $('eye').addEventListener('input', e => look({ eye: Math.round(sliderToEye(+e.target.value)) }));
  $('stretch').addEventListener('input', e => look({ stretch: +e.target.value }));
  $('sun').addEventListener('click', () => look({ sun: -sunSide }));
  document.querySelectorAll('[data-walk]').forEach(b => b.addEventListener('click', () => walk(b.dataset.walk)));
  for (const d of document.querySelectorAll('details'))
    d.addEventListener('toggle', () => d.open && phone.matches && d.scrollIntoView({ block: 'start' }));

  // One finger or the mouse turns the picture. Two fingers enlarge it, and then one finger moves it about.
  let from = null;
  const c = $('picture');
  const stop = () => {
    from = null;
    c.classList.remove('turning');
  };
  c.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return stop();
    if (!state.spot || e.button || c.classList.contains('enlarged')) return;
    from = { x: e.clientX, az: state.spot.az, still: e.pointerType === 'mouse' ? 3 : 9 };
    c.setPointerCapture(e.pointerId);
    c.classList.add('turning');
  });
  c.addEventListener('pointermove', e => {
    if (!from || Math.abs(e.clientX - from.x) < from.still) return;
    from.still = 0;
    look({ az: +((from.az - ((e.clientX - from.x) / c.clientWidth) * state.spot.fov) % 360).toFixed(1) });
  });
  for (const end of ['pointerup', 'pointercancel']) c.addEventListener(end, stop);
  globalThis.visualViewport?.addEventListener('resize', () =>
    c.classList.toggle('enlarged', visualViewport.scale > 1.05),
  );

  // A turned phone or a larger window needs a sharper picture.
  let growing;
  new ResizeObserver(() => {
    clearTimeout(growing);
    growing = setTimeout(() => {
      if (shown === turn && stage.pixels > 1.3 * c.width) restyle();
    }, 400);
  }).observe(c);

  addEventListener('popstate', () => {
    const l = readLink(location.hash);
    $('find').value = '';
    if (l?.town) visit(l.town, { ...l, push: false });
    else if (l?.find) goTo(l.find, { push: false });
    else showFirst();
  });
}

async function start() {
  if (typeof OffscreenCanvas === 'undefined')
    return say('This browser is too old to draw posters. Please update it.', true);
  buildControls();
  listen();
  syncControls(state);
  const base = document.baseURI;
  const json = async file => {
    try {
      return JSON.parse(await ownFile(new URL(file, base)));
    } catch {
      return null;
    }
  };
  const [posters, places] = await Promise.all([json('examples/posters.json'), json('data/views.json')]);
  examples = (posters || []).map(e => {
    const { palette, sky } = fromLink(e.link, { palettes: PALETTES, skies: SKIES, formats: FORMATS });
    return { ...e, style: { palette, sky } };
  });
  picked = places?.views || {};
  ideas = places?.ideas || [];
  const engineReady = engine('start', {
    prefix: document.querySelector('meta[name=tile-prefix]')?.content || '',
    letters: String(new URL('data/letters.json', base)),
    landmarks: String(new URL('data/landmarks.json', base)),
  });
  engineReady.catch(e => fail(e, turn));
  $('gallery').hidden = !examples.length;
  $('examples').append(
    ...examples.map(({ name, file, link }) => {
      const a = document.createElement('a');
      const i = new Image(480, 720);
      a.href = link;
      i.src = 'examples/' + file;
      i.alt = `Poster of ${name}`;
      i.loading = 'lazy';
      a.append(i);
      a.addEventListener('click', e => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return; // a new tab or window, as with every link
        e.preventDefault();
        const l = readLink(link);
        $('find').value = '';
        visit(l.town, l);
        bringIntoView();
      });
      return a;
    }),
  );

  const asked = readLink(location.hash);
  chosen = !!(asked?.palette || asked?.sky);
  if (asked?.town) return visit(asked.town, { ...asked, push: false });
  if (asked?.find && (await goTo(asked.find, { push: false }))) return;
  showFirst(!!asked?.find);
}
start();

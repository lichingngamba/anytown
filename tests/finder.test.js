import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeFinder } from '../src/finder.js';

/** As much of a web page as the search box needs. */
class Element {
  listeners = {};
  attributes = {};
  children = [];
  value = '';
  hidden = true;
  addEventListener(type, f) {
    this.listeners[type] ??= [];
    this.listeners[type].push(f);
  }
  fire(type, more) {
    for (const f of this.listeners[type] || []) f({ preventDefault() {}, ...more });
  }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
  }
  removeAttribute(k) {
    delete this.attributes[k];
  }
  append(...items) {
    this.children.push(...items);
  }
  prepend(...items) {
    this.children.unshift(...items);
  }
  replaceChildren(...items) {
    this.children = items;
  }
  querySelectorAll() {
    return this.children.filter(c => c.attributes.role === 'option');
  }
  blur() {
    this.fire('blur');
  }
  select() {}
}
globalThis.document = { createElement: () => new Element() };

const wait = ms => new Promise(r => setTimeout(r, ms));
const town = (name, more) => ({ name, region: '', countryName: 'X', lat: name.length, lon: 1, ...more });

/** A search box whose answers we send by hand. */
function setUp() {
  const field = new Element();
  const list = new Element();
  const questions = [];
  const visited = [];
  const troubles = [];
  const hints = [];
  makeFinder({
    field,
    list,
    search: (_job, text, early) => new Promise(answer => questions.push({ text, early, answer })),
    onTown: t => visited.push(t),
    onTrouble: () => troubles.push('no list'),
    onHint: t => hints.push(t),
  });
  const type = async text => {
    field.value = text;
    field.fire('input');
    await wait(110);
  };
  const enter = () => field.fire('keydown', { key: 'Enter' });
  const shown = () => (list.hidden ? null : list.children.map(c => c.textContent ?? c.children[0]));
  const names = () => visited.map(t => t.name);
  return { field, list, type, enter, questions, visited, names, shown, troubles, hints };
}

test('Enter waits for the answer to what was typed, and never takes an older list', async () => {
  const s = setUp();
  await s.type('Bei');
  s.questions[0].answer([town('Beijing')]);
  await wait(0);
  assert.deepEqual(s.shown(), ['Beijing']);
  s.field.value = 'Beirut'; // typed and sent before the list has caught up
  s.field.fire('input');
  s.enter();
  await wait(0);
  assert.deepEqual(s.names(), []);
  s.questions[1].answer([town('Beirut')]);
  await wait(0);
  assert.deepEqual(s.names(), ['Beirut']);
});

test('bigger towns show while the long list is loading', async () => {
  const s = setUp();
  await s.type('Hall');
  s.questions[0].early([town('Halle')]);
  assert.deepEqual(s.shown(), ['Halle']);
  s.enter(); // the list belongs to this text, so its first line is what people see and mean
  assert.deepEqual(s.names(), ['Halle']);

  const t = setUp();
  t.field.value = 'Hall';
  t.field.fire('input');
  t.enter();
  t.questions[0].early([town('Halle')]); // perhaps there is a small town called Hall
  assert.deepEqual(t.names(), []);
  t.questions[0].answer([town('Hall'), town('Halle')]);
  await wait(0);
  assert.deepEqual(t.names(), ['Hall']);
});

test('a guess has to be confirmed', async () => {
  const s = setUp();
  s.field.value = 'Insbruck';
  s.field.fire('input');
  s.enter();
  s.questions[0].answer([town('Innsbruck', { guess: true })]);
  await wait(0);
  assert.deepEqual(s.names(), []);
  assert.deepEqual(s.shown(), ['Did you mean', 'Innsbruck']);
  s.enter();
  assert.deepEqual(s.names(), ['Innsbruck']);
});

test('unknown names and short links get advice, and Enter does no harm', async () => {
  const s = setUp();
  await s.type('Qqqq');
  s.questions[0].answer([]);
  await wait(0);
  assert.match(s.shown()[0], /do not know this name/);
  s.enter();
  await wait(0);
  await s.type('https://maps.app.goo.gl/abc');
  s.questions.at(-1).answer([]);
  await wait(0);
  assert.match(s.shown()[0], /short link/);
  assert.deepEqual(s.names(), []);
});

test('the list does not open again after people have left the box', async () => {
  const s = setUp();
  await s.type('Bern');
  s.field.blur();
  s.questions[0].answer([town('Bern')]);
  await wait(0);
  assert.equal(s.shown(), null);
});

test('a finger can push the list up without choosing a town', async () => {
  const s = setUp();
  await s.type('Spring');
  s.questions[0].answer([town('Springfield'), town('Spring Valley')]);
  await wait(0);
  const line = s.list.children[1];
  line.fire('pointerdown');
  line.fire('pointercancel');
  assert.deepEqual(s.names(), []);
  line.fire('click');
  assert.deepEqual(s.names(), ['Spring Valley']);
});

test('a point far out at sea belongs to no country', async () => {
  const s = setUp();
  const go = async (text, near) => {
    await s.type(text);
    s.questions.at(-1).answer({ country: 'GH', countryName: 'Ghana', region: 'Western', ...near });
    await wait(0);
    s.enter();
    return s.visited.at(-1);
  };
  const sea = await go('0, 0', { name: 'Takoradi', kilometres: 575 });
  assert.deepEqual([sea.name, sea.country, sea.region, sea.lat], ['', undefined, undefined, 0]);
  const beach = await go('4.88, -1.75', { name: 'Takoradi', kilometres: 2 });
  assert.deepEqual([beach.name, beach.country], ['Takoradi', 'GH']);
});

test('hints in the list are read out, too', async () => {
  const s = setUp();
  await s.type('Qqqq');
  s.questions[0].answer([]);
  await wait(0);
  assert.match(s.hints.at(-1), /do not know this name/);
});

// The search box and its list of suggestions, for the mouse, the keyboard and screen readers.

import { isSure, readPlace } from './search.js';

/** What to say when nothing was found. */
function advice(text) {
  if (/goo\.gl|^https?:\/\/\S+$/i.test(text))
    return /goo\.gl/i.test(text)
      ? 'This short link does not tell us the place. Open it first, then copy the long address.'
      : 'There is no place in this link. Links from Google Maps, Apple Maps and OpenStreetMap work.';
  return 'We do not know this name. Our list has towns and villages from about 500 people. Is yours smaller? Find it on openstreetmap.org and paste the address of that page here.';
}

/**
 * @param {object} o
 * @param {HTMLInputElement} o.field  where people type
 * @param {HTMLElement} o.list        where the suggestions go
 * @param {Function} o.search         asks the worker in towns.js
 * @param {Function} o.onTown         gets the town somebody chose
 * @param {Function} o.onTrouble      is called if the list of towns is missing
 * @param {Function} o.onHint         gets every hint in the list, for screen readers
 */
export function makeFinder({ field, list, search, onTown, onTrouble, onHint }) {
  let options = [];
  let active = -1;
  let listed = ''; // the text that the options belong to
  let going = false; // somebody pressed Enter before the answer was there
  let asked = 0; // counts questions; answers to older ones are thrown away
  let typing;

  async function suggest() {
    clearTimeout(typing);
    const text = field.value.trim();
    const mine = ++asked;
    if (!text) return close();
    const use = (found, early) => {
      if (mine !== asked) return;
      const kept = options[active];
      options = found;
      listed = text;
      const [first] = found;
      if (going && isSure(first, text, early)) return choose(0);
      if (!early) going = false;
      show(first ? (first.guess ? 'Did you mean' : '') : advice(text));
      const same = kept ? found.findIndex(o => o.lat === kept.lat && o.lon === kept.lon) : -1;
      if (same > 0) mark(same);
    };
    const slow = setTimeout(() => {
      if (mine !== asked || options.length) return;
      show('Loading the list of towns…');
    }, 400);
    try {
      use(await look(text, found => use(found, true)));
    } catch {
      onTrouble();
    }
    clearTimeout(slow);
  }

  const named = t => ({
    ...t,
    label: t.own ? `${t.own} (${t.name})` : t.name,
    note: [t.region !== t.name && t.region, t.countryName].filter(Boolean).join(', '),
  });

  /** `early` gets the bigger towns while the list of small ones is still on its way. */
  async function look(text, early) {
    const place = readPlace(text);
    if (!place) return (await search('find', text, found => early(found.map(named)))).map(named);
    const near = await search('nearest', place);
    return [
      {
        ...(near?.kilometres < 100 && near), // out at sea, no country is mentioned
        ...place,
        exact: true,
        name: near && near.kilometres < 25 ? near.name : '',
        label: `${place.lat}, ${place.lon}`,
        note: near?.kilometres < 100 ? `near ${near.name}` : '',
      },
    ];
  }

  function show(message) {
    list.replaceChildren(
      ...options.map((o, i) => {
        const li = document.createElement('li');
        const small = document.createElement('small');
        li.id = 'found-' + i;
        li.setAttribute('role', 'option');
        li.append(o.label);
        small.textContent = o.note;
        li.append(small);
        li.addEventListener('mousedown', e => e.preventDefault()); // the field keeps the focus
        li.addEventListener('click', () => choose(i)); // not earlier, or a finger could not push the list up
        return li;
      }),
    );
    if (message) {
      const li = document.createElement('li');
      li.className = 'message';
      li.textContent = message;
      list.prepend(li);
      onHint(message);
    }
    list.hidden = false;
    field.setAttribute('aria-expanded', 'true');
    mark(options.length ? 0 : -1);
  }

  function mark(i) {
    active = i;
    list.querySelectorAll('[role=option]').forEach((li, k) => li.setAttribute('aria-selected', k === i));
    if (i >= 0) field.setAttribute('aria-activedescendant', 'found-' + i);
    else field.removeAttribute('aria-activedescendant');
  }

  function close() {
    list.hidden = true;
    field.setAttribute('aria-expanded', 'false');
    field.removeAttribute('aria-activedescendant');
    options = [];
    active = -1;
    listed = '';
  }

  function choose(i) {
    const town = options[i];
    if (!town) return;
    going = false;
    asked++;
    close();
    field.value = town.label;
    field.blur();
    onTown(town);
  }

  field.addEventListener('input', () => {
    going = false;
    clearTimeout(typing);
    typing = setTimeout(suggest, 90);
  });
  field.addEventListener('focus', () => field.select());
  field.addEventListener('blur', () => {
    clearTimeout(typing);
    if (!going) asked++; // too late: do not open the list again
    close();
  });
  field.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (options.length) mark((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (e.key === 'Escape') {
      going = false;
      asked++;
      close();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (options.length && listed === field.value.trim()) choose(Math.max(0, active));
      else {
        going = true;
        suggest();
      }
    }
  });
}

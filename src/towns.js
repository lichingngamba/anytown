// The search box, in its own background worker. The list of towns comes with the page,
// so what people type never leaves their computer.

import { ownFile } from './load.js';
import { Towns } from './search.js';

const towns = new Towns();
const load = async file => towns.add(await ownFile(new URL(file, import.meta.url)));
const first = load('../data/towns-1.txt');
const ready = first.then(() => load('../data/towns-2.txt')); // the bigger towns first

self.onmessage = async ({ data: { id, job, ask } }) => {
  try {
    let answer;
    await first;
    if (job === 'find') {
      answer = towns.find(ask);
      if (answer.length < 4 || answer[0].guess) {
        if (towns.lists.length < 2 && answer[0] && !answer[0].guess) postMessage({ id, news: answer });
        await ready;
        answer = towns.find(ask);
      }
    } else {
      await ready;
      answer = towns.nearest(ask);
    }
    postMessage({ id, answer });
  } catch (e) {
    postMessage({ id, error: e.message, kind: e.constructor.name });
  }
};

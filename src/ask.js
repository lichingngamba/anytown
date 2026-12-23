// Talks to a background worker: send a job, get a promise for the answer.

/** What to tell people when a job has failed. The kinds are the names of the error classes in the worker. */
export const why = ({ kind }, otherwise) =>
  ({
    Unavailable: 'The free map service did not answer. Please try again in a minute.',
    Broken: 'A part of this page did not load. Please reload the page.',
    Blind:
      'Your browser gives web pages only noise instead of their pictures, to protect you. Please take the SVG instead.',
  })[kind] || otherwise;

export function hire(file) {
  const worker = new Worker(new URL(file, import.meta.url), { type: 'module' });
  const waiting = new Map();
  let last = 0;
  let alive = false;
  let broken; // a worker that did not start will never answer
  worker.onmessage = ({ data }) => {
    alive = true;
    const w = waiting.get(data.id);
    if (!w) return;
    if (data.news) return w.onNews?.(data.news);
    waiting.delete(data.id);
    if (data.error !== undefined) w.no(Object.assign(new Error(data.error), { kind: data.kind }));
    else w.ok(data.answer);
  };
  worker.onerror = e => {
    const error = Object.assign(new Error(e.message || 'The worker did not start'), { kind: 'Broken' });
    if (!alive) broken = error;
    for (const w of waiting.values()) w.no(error);
    waiting.clear();
  };
  return (job, ask, onNews) =>
    new Promise((ok, no) => {
      if (broken) return no(broken);
      waiting.set(++last, { ok, no, onNews });
      worker.postMessage({ id: last, job, ask });
    });
}

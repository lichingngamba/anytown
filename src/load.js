// Fetches the files that belong to the page itself.

export class Broken extends Error {} // a part of the page is missing; only loading the page again helps

/** The text of a file. Asks up to three times, and never takes an error page for the file. */
export async function ownFile(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.text();
    } catch {
      /* the line may be back in a moment */
    }
    if (attempt === 3) throw new Broken(`${url} could not be loaded`);
    await new Promise(done => setTimeout(done, 500 * attempt));
  }
}

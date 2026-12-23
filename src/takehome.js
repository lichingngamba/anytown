// Taking a poster home: as a file, as a link, or through the share menu of the phone.

import { why } from './ask.js';
import { FORMATS, whereLine } from './formats.js';

const $ = id => document.getElementById(id);
const SHARED = 1440; // pixels: sharp on any phone, and quick to send

const slug = title =>
  (title || 'poster')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'poster';

/**
 * @param {object} o
 * @param {object} o.state      what is on the poster
 * @param {Function} o.make     gives the file as a Blob
 * @param {Function} o.say      tells people when something went wrong
 * @param {Function} o.remember brings the address of the page up to date
 */
export function makeTakeHome({ state, make, say, remember }) {
  const about = () => `${state.words.title}. ${whereLine(state.spot)}`;
  const name = type => `anytown-${slug(state.words.title)}.${type}`;

  /** Runs `work` while the button says so. */
  async function busy(button, work, failed) {
    if (!state.spot?.eye) return say('Please wait until the poster is there.');
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Drawing…';
    try {
      await work();
    } catch (e) {
      console.error(e);
      say(e.kind === 'Dropped' ? 'You went to another place before the file was ready.' : why(e, failed), true);
    }
    button.disabled = false;
    button.textContent = label;
  }

  const download = (type, button) =>
    busy(
      button,
      async () => {
        const { pixels, inches } = FORMATS[state.format].sizes[$('print').value];
        const blob = await make({ type, width: pixels, inches, about: about() });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name(type);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      },
      type === 'png'
        ? 'This browser cannot make a picture that large. Try a smaller size, or the SVG.'
        : 'The file could not be made. Please try again.',
    );

  function flash(button, text) {
    const label = button.dataset.label || button.textContent;
    button.dataset.label = label;
    button.textContent = text;
    setTimeout(() => {
      button.textContent = label;
    }, 1800);
  }

  async function copyLink(button) {
    if (!state.spot?.eye) return say('Please wait until the poster is there.');
    remember();
    try {
      await navigator.clipboard.writeText(location.href);
      flash(button, 'Link copied');
    } catch {
      prompt('Copy this link:', location.href);
    }
  }

  let drawn = {}; // the last picture, so that a second tap does not have to draw it again
  /** Hands the picture itself to the share menu, together with the link that opens it here. */
  const sharePicture = button =>
    busy(
      button,
      async () => {
        remember();
        if (drawn.link !== location.href) {
          const blob = await make({ type: 'png', width: SHARED, inches: SHARED / 300, about: about() });
          drawn = { link: location.href, file: new File([blob], name('png'), { type: 'image/png' }) };
        }
        try {
          await navigator.share({ files: [drawn.file], text: drawn.link });
        } catch (e) {
          // Phones only allow this right after a tap. If drawing took too long, the next tap works.
          if (e.name === 'NotAllowedError') say('The picture is ready. Please tap “Share picture” once more.');
          else if (e.name !== 'AbortError') throw e;
        }
      },
      'The picture could not be shared. You can download it instead.',
    );

  $('save').addEventListener('click', e => download('png', e.target));
  $('save-svg').addEventListener('click', e => download('svg', e.target));
  $('share').addEventListener('click', e => copyLink(e.target));
  const test = new File([''], 'test.png', { type: 'image/png' });
  $('share-picture').hidden = !navigator.canShare?.({ files: [test] });
  $('share-picture').addEventListener('click', e => sharePicture(e.target));
}

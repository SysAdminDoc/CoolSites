'use strict';

// The rules a thumbnail has to meet, in one place so the generator that writes
// them and the lint that checks them cannot drift apart.
//
// thumbs.json is the third cache beside stars.json and favicons.json. Each key
// is an entry URL. The value is either a capture:
//   { "file": "example.com.avif", "hash": "<ThumbHash, base64>", "capturedAt": "2026-12-07" }
// or the record of one that cannot be had:
//   { "failed": "blocked", "capturedAt": "2026-12-07" }
// The second kind is what stops every run from asking a bot wall the same
// question again. An entry with no key at all is one nobody has tried yet.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const THUMBS_FILE = 'thumbs.json';
const THUMB_DIR = 'thumbs';

// The preview card is about 300px wide, so 480 keeps it sharp on a laptop
// screen at 1.5x without paying for a size nobody sees.
const THUMB_WIDTH = 480;
const THUMB_HEIGHT = 300;

// Committed images are in the repository for good: a later commit can delete
// them from the tree and never from the history. Both ceilings are there so
// that cost is a decision and not something a retuned encoder setting does on
// its own. A typical capture is a few kilobytes, so both leave plenty of room
// for the directory to grow and none for a setting that got out of hand.
const MAX_THUMB_BYTES = 64 * 1024;
const MAX_THUMBS_TOTAL_BYTES = 12 * 1024 * 1024;

const FILE_PATTERN = /^[a-z0-9][a-z0-9.-]{0,90}\.avif$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// A ThumbHash of an opaque image is 5 header bytes plus up to 4 bits per term.
const MIN_HASH_BYTES = 5;
const MAX_HASH_BYTES = 25;

// Below this spread of brightness the page rendered as one flat colour, which
// is a page that did not load and not a design choice anybody made.
const BLANK_LUMINANCE_SPREAD = 2.5;

// Interstitials that answer 200 and are not the site. Matched against the
// document title, anchored at the start so a blog post about Cloudflare does
// not count.
const BLOCKED_TITLE = /^\s*(?:just a moment|attention required|access denied|verif(?:y|ying) (?:you are|that you(?:'re| are)) (?:a )?human|are you a robot|security check|pardon our interruption|403 forbidden|one moment, please|checking your browser|human verification)/i;

// A name a person can read in a directory listing: the address with everything
// that is not a letter, digit or dot turned into a dash.
function thumbStem(rawUrl) {
  const url = new URL(rawUrl);
  const text = `${url.hostname.replace(/^www\./, '')}${url.pathname}${url.search}`.toLowerCase();
  const stem = text
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
    .replace(/[-.]+$/, '');
  return stem || 'site';
}

// `taken` is every file name already promised to a different URL. Two addresses
// can flatten to the same stem (a/b and a-b), so the second one gets a number.
function thumbFileFor(rawUrl, taken = new Set()) {
  const stem = thumbStem(rawUrl);
  let file = `${stem}.avif`;
  for (let n = 2; taken.has(file); n++) file = `${stem}-${n}.avif`;
  return file;
}

function isAvif(bytes) {
  if (!bytes || bytes.length < 12) return false;
  if (bytes.subarray(4, 8).toString('latin1') !== 'ftyp') return false;
  const brand = bytes.subarray(8, 12).toString('latin1');
  return brand === 'avif' || brand === 'avis';
}

function looksBlank(rgba) {
  const pixels = Math.floor(rgba.length / 4);
  if (!pixels) return true;
  let sum = 0;
  let sumOfSquares = 0;
  for (let i = 0, j = 0; i < pixels; i++, j += 4) {
    const luminance = 0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2];
    sum += luminance;
    sumOfSquares += luminance * luminance;
  }
  const mean = sum / pixels;
  return Math.sqrt(Math.max(0, sumOfSquares / pixels - mean * mean)) < BLANK_LUMINANCE_SPREAD;
}

function looksBlocked(title) {
  return BLOCKED_TITLE.test(String(title || ''));
}

// A challenge that keeps the site's own title gets past the title check. What
// gives it away is how little the page says: a line asking the visitor to prove
// something, a box to type in, and nothing else. An article about captchas says
// a great deal more, which is what the length limit is for.
const CHALLENGE_TEXT = /\b(captcha|characters (seen|shown) in the image|verify (that )?you are (a )?human|verifying (that )?you are (a )?human|not a robot|unusual traffic|verifying (the|your) (device|browser|connection)|checking (the|your) browser|available after verification)\b/i;
const CHALLENGE_TEXT_LIMIT = 600;

function looksLikeChallenge(text) {
  const visible = String(text || '').replace(/\s+/g, ' ').trim();
  return visible.length <= CHALLENGE_TEXT_LIMIT && CHALLENGE_TEXT.test(visible);
}

// A screenshot is taken from somebody's desk and then published. An IP lookup,
// a speed test or a weather page prints the visitor's address, provider and
// nearest town straight onto the page, so a capture of one is a picture of
// where the person running this command lives. These turn what the outside
// world can see of a connection into the strings to look for.
//
// `facts` is { addresses, hostnames, places, networks }, each a list of strings
// as an IP information service reports them.
function visitorMarkers(facts = {}) {
  const markers = new Set();
  const add = value => {
    const text = String(value || '').trim().toLowerCase();
    // Anything shorter matches by accident: "ny" is in half the web.
    if (text.length >= 4) markers.add(text);
  };

  for (const address of facts.addresses || []) {
    const text = String(address || '').trim().toLowerCase();
    const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
    if (v4) {
      const [, a, b, c, d] = v4;
      add(text);
      // The forms the same address takes elsewhere on a page: the /24 it sits
      // in, and the dashed and reversed spellings providers use in host names.
      add(`${a}.${b}.${c}.`);
      add(`${a}-${b}-${c}-${d}`);
      add(`${d}.${c}.${b}.${a}`);
    } else if (text.includes(':')) {
      add(text);
      // The /64 is the household. The rest changes with the device.
      const groups = text.split(':');
      if (groups.length >= 4 && groups.slice(0, 4).every(Boolean)) add(groups.slice(0, 4).join(':'));
    }
  }

  for (const hostname of facts.hostnames || []) {
    const text = String(hostname || '').trim().toLowerCase();
    add(text);
    // Minus the label that encodes the address, what is left names the
    // provider's local exchange.
    const labels = text.split('.');
    if (labels.length >= 4) add(labels.slice(1).join('.'));
  }

  for (const place of facts.places || []) add(place);

  for (const network of facts.networks || []) {
    const text = String(network || '').trim().toLowerCase();
    const asn = /\bas\d{2,}\b/.exec(text);
    if (asn) add(asn[0]);
    const name = text.replace(/\bas\d{2,}\b/, '').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
    add(name);
    // "example broadband of america inc" also appears as its first two
    // words, and one word alone would match any article about the company.
    const words = name.split(' ');
    if (words.length > 2) add(words.slice(0, 2).join(' '));
  }

  return [...markers];
}

// Returns the marker the text gives away, or null.
function mentionsVisitor(text, markers) {
  const haystack = String(text || '').toLowerCase();
  return markers.find(marker => haystack.includes(marker)) || null;
}

function hasCapture(record) {
  return Boolean(record && typeof record === 'object' && typeof record.file === 'string' && typeof record.hash === 'string');
}

function readThumbs(root = ROOT) {
  const file = path.join(root, THUMBS_FILE);
  if (!fs.existsSync(file)) return {};
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${THUMBS_FILE} must be an object`);
  return parsed;
}

// One record per line, sorted. Regenerating a handful of thumbnails should
// read as a handful of changed lines, and JSON.stringify's indented form would
// spend five lines on each of them.
function serializeThumbs(thumbs) {
  const keys = Object.keys(thumbs).sort();
  if (!keys.length) return '{}\n';
  return `{\n${keys.map(key => `  ${JSON.stringify(key)}: ${JSON.stringify(thumbs[key])}`).join(',\n')}\n}\n`;
}

function writeThumbs(thumbs, root = ROOT) {
  fs.writeFileSync(path.join(root, THUMBS_FILE), serializeThumbs(thumbs));
}

// Everything the lint holds a thumbnail set to. Returns messages rather than
// throwing so one run reports every problem.
//
// A record whose entry has moved to a new URL, or left the directory, is not a
// problem here. The page looks a screenshot up by the entry's current URL, so
// no reader ever meets one, and the next update:thumbs run prunes it. Failing
// lint on it would make fixing a URL need Chrome and ffmpeg. Its image is still
// checked and still counts toward the ceiling.
function checkThumbs({ thumbs, root = ROOT }) {
  const problems = [];
  const dir = path.join(root, THUMB_DIR);
  const onDisk = fs.existsSync(dir) ? fs.readdirSync(dir) : [];

  if (!thumbs || typeof thumbs !== 'object' || Array.isArray(thumbs)) {
    return [`${THUMBS_FILE} must be an object`];
  }

  const claimed = new Map();
  let totalBytes = 0;
  for (const [url, record] of Object.entries(thumbs)) {
    const label = `${THUMBS_FILE} ${url}`;
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      problems.push(`${label}: must be an object`);
      continue;
    }
    if (!DATE_PATTERN.test(String(record.capturedAt || ''))) problems.push(`${label}: capturedAt must be a YYYY-MM-DD date`);
    if (record.failed !== undefined) {
      if (typeof record.failed !== 'string' || !record.failed.trim()) problems.push(`${label}: failed has to say why`);
      if (record.file !== undefined || record.hash !== undefined) problems.push(`${label}: a failed capture cannot also name an image`);
      continue;
    }
    if (typeof record.file !== 'string' || !FILE_PATTERN.test(record.file)) {
      problems.push(`${label}: file must be a plain lower-case .avif name, not ${JSON.stringify(record.file)}`);
      continue;
    }
    if (claimed.has(record.file)) problems.push(`${label}: ${record.file} is already the thumbnail for ${claimed.get(record.file)}`);
    claimed.set(record.file, url);

    const hashBytes = typeof record.hash === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(record.hash)
      ? Buffer.from(record.hash, 'base64').length
      : 0;
    if (hashBytes < MIN_HASH_BYTES || hashBytes > MAX_HASH_BYTES) problems.push(`${label}: hash is not a ThumbHash`);

    const file = path.join(dir, record.file);
    if (!fs.existsSync(file)) {
      problems.push(`${label}: ${THUMB_DIR}/${record.file} does not exist`);
      continue;
    }
    const bytes = fs.readFileSync(file);
    totalBytes += bytes.length;
    if (!isAvif(bytes)) problems.push(`${THUMB_DIR}/${record.file}: not an AVIF image`);
    if (bytes.length > MAX_THUMB_BYTES) {
      problems.push(`${THUMB_DIR}/${record.file}: ${(bytes.length / 1024).toFixed(1)}KB is over the ${MAX_THUMB_BYTES / 1024}KB per-image ceiling`);
    }
  }

  for (const name of onDisk) {
    if (!claimed.has(name)) problems.push(`${THUMB_DIR}/${name}: nothing in ${THUMBS_FILE} points at this file. Run npm run update:thumbs to remove it.`);
  }

  if (totalBytes > MAX_THUMBS_TOTAL_BYTES) {
    problems.push(`${THUMB_DIR}/ holds ${(totalBytes / 1048576).toFixed(1)}MB, over the ${MAX_THUMBS_TOTAL_BYTES / 1048576}MB ceiling. These files stay in the repository history for good.`);
  }
  return problems;
}

// The page never fetches thumbs.json to find out whether there are thumbnails.
// It reads `covered` from the manifest record it already has, so a wrong number
// either hides a view that works or offers one with nothing in it. `thumbs` is
// null when there is no thumbs.json, `record` is cache-manifest.json's entry.
function checkThumbsRecord({ thumbs, record }) {
  if (thumbs === null) {
    return record
      ? [`cache-manifest.json.thumbs describes ${THUMBS_FILE}, which is not there. The page would offer a preview view with nothing in it. Run npm run update:thumbs, or delete the record.`]
      : [];
  }
  if (!record || typeof record !== 'object') return [];
  const covered = Object.values(thumbs).filter(hasCapture).length;
  return record.covered === covered
    ? []
    : [`cache-manifest.json.thumbs.covered says ${record.covered}, ${THUMBS_FILE} holds ${covered} thumbnails. Re-run npm run update:thumbs.`];
}

module.exports = {
  ROOT, THUMBS_FILE, THUMB_DIR, THUMB_WIDTH, THUMB_HEIGHT, MAX_THUMB_BYTES, MAX_THUMBS_TOTAL_BYTES,
  thumbStem, thumbFileFor, isAvif, looksBlank, looksBlocked, looksLikeChallenge, visitorMarkers, mentionsVisitor,
  hasCapture, readThumbs, serializeThumbs, writeThumbs, checkThumbs, checkThumbsRecord
};

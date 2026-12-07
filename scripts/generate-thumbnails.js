'use strict';

// Takes a screenshot of every entry and keeps it as a small AVIF in thumbs/,
// with a ThumbHash in thumbs.json so the page has something to paint before the
// image arrives. The images are committed, so the page asks no third party for
// a screenshot and no screenshot API sees what a reader is browsing.
//
// It runs locally and on purpose: there is no CI here to run it, and a capture
// is the one step that loads other people's pages in a real browser. Each one
// gets a private browsing context that is thrown away afterwards, downloads are
// refused, dialogs are dismissed and popups are blocked.
//
// Chrome takes the screenshot and ffmpeg does the scaling and the AV1 encode,
// because Chrome cannot write AVIF and package.json may not declare a
// dependency. Both are looked up on the machine: CHROME_PATH and FFMPEG_PATH
// override the search.
//
// The pictures are taken from your connection and then published, and a fair
// number of the sites listed here exist to tell a visitor their own IP address,
// provider and town. So before the first capture this asks what the outside
// world can see of the connection, and any page whose text shows any of it is
// recorded as a failure and gets no picture. Text drawn into a canvas or a map
// is invisible to that check. Look through thumbs/ before committing it, and
// use --drop on anything that should not be public.
//
//   node scripts/generate-thumbnails.js              entries nobody has tried yet
//   node scripts/generate-thumbnails.js --retry-failed   and the ones recorded as failed
//   node scripts/generate-thumbnails.js --all        every entry again
//   node scripts/generate-thumbnails.js --only <text>    entries whose name or URL contains <text>
//   node scripts/generate-thumbnails.js --drop <text>    delete those thumbnails and keep them deleted
//   --limit <n> stops after n entries, --concurrency <n> sets the number of tabs (default 2)

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { startChrome, removeProfile, connectBrowser } = require('./lib/chrome');
const { rgbaToThumbHash } = require('./lib/thumbhash');
const { record } = require('./lib/cache-manifest');
const {
  ROOT, THUMBS_FILE, THUMB_DIR, THUMB_WIDTH, THUMB_HEIGHT, MAX_THUMB_BYTES, MAX_THUMBS_TOTAL_BYTES,
  thumbFileFor, looksBlank, looksBlocked, looksLikeChallenge, visitorMarkers, mentionsVisitor, hasCapture,
  readThumbs, writeThumbs
} = require('./lib/thumbnails');

const VIEWPORT = { width: 1280, height: 800 };
// The ThumbHash input. Its sides only have to stay under 100 and keep the shape.
const SAMPLE = { width: 96, height: 60 };
const NAVIGATION_TIMEOUT_MS = 25000;
const SCREENSHOT_TIMEOUT_MS = 15000;
// Web fonts, hero images and entrance animations all land after the load event.
const SETTLE_MS = 2000;
const SAVE_EVERY = 20;
// Tried from the top until one fits under the per-image ceiling. A photograph
// of a landing page needs a harder squeeze than a page of text.
const QUALITY_STEPS = [32, 40, 48, 56];

// The consent banners that cover the most pages. Hidden through the CSSOM
// because a page's own content security policy would refuse an injected
// stylesheet. Nothing is clicked: accepting on a reader's behalf is not this
// script's call to make.
const CONSENT_SELECTORS = [
  '#onetrust-consent-sdk', '#CybotCookiebotDialog', '#CybotCookiebotDialogBodyUnderlay', '#usercentrics-root',
  '#didomi-host', '#truste-consent-track', '#iubenda-cs-banner', '#cmpbox', '#cmpwrapper',
  '#cookie-banner', '#cookie-notice', '#cookie-consent', '#cookieConsent', '#gdpr-banner',
  '.cookie-banner', '.cookie-notice', '.cookie-consent', '.gdpr-banner', '.cc-window', '.cc-banner',
  '.fc-consent-root', '.osano-cm-window', '.qc-cmp2-container', '.cky-consent-container'
];

// A thumbnail somebody deleted on purpose. --all and --retry-failed leave these
// alone, because the reason it was dropped is usually still true and a refresh
// that quietly put it back would undo a decision nobody was asked about.
const REMOVED_BY_HAND = 'removed by hand';
const VISITOR_REQUEST_TIMEOUT_MS = 10000;

// Services that answer "what do you see when I connect?". More than one,
// because they disagree about the town and any of them can be down or rate
// limited. Every one of these already sees this address the moment a capture
// loads a page from it.
const VISITOR_SOURCES = [
  {
    url: 'https://ipinfo.io/json',
    read: body => ({ addresses: [body.ip], hostnames: [body.hostname], places: [body.city, body.postal], networks: [body.org] })
  },
  {
    url: 'https://ipwho.is/',
    read: body => {
      const connection = body.connection || {};
      return {
        addresses: [body.ip],
        places: [body.city, body.postal],
        networks: [connection.asn ? `AS${connection.asn} ${connection.org || ''}` : connection.org, connection.isp]
      };
    }
  },
  {
    url: 'https://free.freeipapi.com/api/json',
    read: body => ({
      addresses: [body.ipAddress],
      places: [body.cityName, body.zipCode],
      networks: [body.asn ? `AS${body.asn} ${body.asnOrganization || ''}` : body.asnOrganization]
    })
  },
  { url: 'https://api.ipify.org?format=json', read: body => ({ addresses: [body.ip] }) },
  // Fails on a connection with no IPv6, which is an answer in itself.
  { url: 'https://api6.ipify.org?format=json', read: body => ({ addresses: [body.ip] }) }
];

// Everything a reader of the page could see, including what sits inside
// same-origin frames, form fields and open shadow roots.
const VISIBLE_TEXT = `(() => {
  const parts = [document.title];
  const read = doc => {
    if (!doc || !doc.documentElement) return;
    parts.push(doc.documentElement.innerText || '');
    for (const element of doc.querySelectorAll('*')) {
      if (element.shadowRoot) parts.push(element.shadowRoot.textContent || '');
      if (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') parts.push(element.value || '');
      if (element.tagName === 'IFRAME' || element.tagName === 'FRAME') {
        try { read(element.contentDocument); } catch { /* another origin */ }
      }
    }
  };
  read(document);
  return parts.join('\\n').slice(0, 2000000);
})()`;

async function learnVisitor() {
  const facts = { addresses: [], hostnames: [], places: [], networks: [] };
  let answered = 0;
  await Promise.all(VISITOR_SOURCES.map(async source => {
    try {
      const response = await fetch(source.url, {
        signal: AbortSignal.timeout(VISITOR_REQUEST_TIMEOUT_MS),
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) return;
      const found = source.read(await response.json());
      for (const [kind, values] of Object.entries(found)) facts[kind].push(...values.filter(Boolean).map(String));
      answered++;
    } catch { /* one service being down is why there are several */ }
  }));
  // Fails closed. Without the address there is nothing to compare a page
  // against, and the alternative is publishing it and finding out later.
  if (!facts.addresses.length) {
    throw new Error('Could not learn this connection\'s public address from any of the IP services, so there is no way to keep it out of the screenshots. Nothing was captured. Check the network and run it again.');
  }
  return { markers: visitorMarkers(facts), answered };
}

class CaptureFailure extends Error {
  constructor(reason, definitive) {
    super(reason);
    this.reason = reason;
    // A bot wall or a 404 is a fact about the site. A timeout is a fact about
    // this minute, and recording it would freeze the entry without a picture
    // until somebody remembered to pass --retry-failed.
    this.definitive = definitive;
  }
}

function delay(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function withTimeout(promise, milliseconds) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new CaptureFailure('timeout', false)), milliseconds);
    })
  ]).finally(() => clearTimeout(timer));
}

function argumentAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function positiveInteger(flag, fallback) {
  const raw = argumentAfter(flag);
  if (raw === undefined) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${flag} needs a whole number above zero`);
  return value;
}

function findFfmpeg() {
  const executable = process.env.FFMPEG_PATH || 'ffmpeg';
  const probe = spawnSync(executable, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true });
  if (probe.error || probe.status !== 0) {
    throw new Error('ffmpeg was not found. It scales each screenshot and writes the AVIF. Install it, or point FFMPEG_PATH at one.');
  }
  const encoder = ['libaom-av1', 'libsvtav1'].find(name => probe.stdout.includes(` ${name} `));
  if (!encoder) throw new Error('This ffmpeg has no AV1 encoder. It needs libaom-av1 or libsvtav1 to write AVIF.');
  return { executable, encoder };
}

function runFfmpeg(ffmpeg, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg.executable, ['-hide_banner', '-loglevel', 'error', ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
    const out = [];
    let err = '';
    child.stdout.on('data', chunk => out.push(chunk));
    child.stderr.on('data', chunk => { err += String(chunk); });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(`ffmpeg exited ${code}: ${err.trim().split('\n').pop() || 'no message'}`));
    });
    // ffmpeg can exit before it has read everything, which surfaces here as
    // EPIPE. The close handler above already reports why.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

function samplePixels(ffmpeg, png) {
  return runFfmpeg(ffmpeg, [
    '-f', 'png_pipe', '-i', 'pipe:0',
    '-vf', `scale=${SAMPLE.width}:${SAMPLE.height}:flags=area`,
    '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'
  ], png);
}

async function encodeAvif(ffmpeg, png, target) {
  const codec = quality => ffmpeg.encoder === 'libaom-av1'
    ? ['-c:v', 'libaom-av1', '-still-picture', '1', '-crf', String(quality), '-b:v', '0', '-cpu-used', '6']
    : ['-c:v', 'libsvtav1', '-crf', String(quality), '-preset', '6'];
  for (const quality of QUALITY_STEPS) {
    await runFfmpeg(ffmpeg, [
      '-y', '-f', 'png_pipe', '-i', 'pipe:0',
      '-vf', `scale=${THUMB_WIDTH}:${THUMB_HEIGHT}:flags=lanczos`,
      '-frames:v', '1', ...codec(quality), '-pix_fmt', 'yuv420p', target
    ], png);
    if (fs.statSync(target).size <= MAX_THUMB_BYTES) return fs.statSync(target).size;
  }
  fs.rmSync(target, { force: true });
  throw new CaptureFailure('too large to encode under the ceiling', true);
}

function classifyNavigationError(text) {
  // Chrome's own vocabulary. A name that does not resolve or a certificate
  // that does not verify is the site's standing condition; the rest is weather.
  const definitive = /ERR_NAME_NOT_RESOLVED|ERR_CERT_|ERR_SSL_|ERR_ABORTED|ERR_BLOCKED_BY|ERR_INVALID_|ERR_UNSAFE_/.test(text);
  return new CaptureFailure(text.replace(/^net::/, '').toLowerCase(), definitive);
}

async function screenshot(browser, url, userAgent, markers) {
  const { browserContextId } = await browser.send('Target.createBrowserContext', { disposeOnDetach: true });
  let targetId;
  try {
    await browser.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId });
    ({ targetId } = await browser.send('Target.createTarget', {
      url: 'about:blank', browserContextId, width: VIEWPORT.width, height: VIEWPORT.height
    }));
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => browser.send(method, params, sessionId);

    let loaded = false;
    let domReady = false;
    let status = 0;
    let mainFrameId = null;
    const stopListening = browser.on(message => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Page.loadEventFired') loaded = true;
      else if (message.method === 'Page.domContentEventFired') domReady = true;
      else if (message.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
      else if (message.method === 'Network.responseReceived'
        && message.params.type === 'Document' && message.params.frameId === mainFrameId) status = message.params.response.status;
    });

    try {
      await send('Page.enable');
      await send('Network.enable');
      await send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setUserAgentOverride', { userAgent });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      // A clock in the corner of a page says what timezone the picture was
      // taken in. Nobody needs to know.
      await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
      await send('Emulation.setLocaleOverride', { locale: 'en-US' });
      mainFrameId = (await send('Page.getFrameTree')).frameTree.frame.id;

      const navigation = await withTimeout(send('Page.navigate', { url }), NAVIGATION_TIMEOUT_MS);
      if (navigation.errorText) throw classifyNavigationError(navigation.errorText);

      const deadline = Date.now() + NAVIGATION_TIMEOUT_MS;
      while (!loaded && Date.now() < deadline) await delay(100);
      // A page that parsed but is still pulling in a slow tracker is worth a
      // picture. One that never got as far as its own markup is not.
      if (!loaded && !domReady) throw new CaptureFailure('timeout', false);
      await delay(SETTLE_MS);

      if (status === 408 || status === 425 || status === 429 || status >= 500) throw new CaptureFailure(`http ${status}`, false);
      if (status >= 400) throw new CaptureFailure(`http ${status}`, true);

      const evaluate = async expression => {
        const result = await send('Runtime.evaluate', { expression, returnByValue: true });
        return result.result ? result.result.value : undefined;
      };
      if (looksBlocked(await evaluate('document.title'))) throw new CaptureFailure('blocked', true);
      await evaluate(`for (const element of document.querySelectorAll(${JSON.stringify(CONSENT_SELECTORS.join(','))})) element.style.setProperty('display', 'none', 'important')`).catch(() => {});

      const shot = await withTimeout(send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, ...VIEWPORT, scale: 1 }
      }), SCREENSHOT_TIMEOUT_MS);
      // Read after the picture, not before. An address that a late request
      // paints in between then counts against the capture, where the other
      // order would have let it through.
      const visible = await evaluate(VISIBLE_TEXT);
      if (mentionsVisitor(visible, markers)) throw new CaptureFailure('shows visitor details', true);
      if (looksLikeChallenge(visible)) throw new CaptureFailure('blocked', true);
      return Buffer.from(shot.data, 'base64');
    } finally {
      stopListening();
    }
  } finally {
    if (targetId) await browser.send('Target.closeTarget', { targetId }).catch(() => {});
    await browser.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function chooseTargets(sites, thumbs) {
  const only = argumentAfter('--only');
  const everything = process.argv.includes('--all');
  const retryFailed = process.argv.includes('--retry-failed');
  if (process.argv.includes('--only') && !only) throw new Error('--only needs the text to look for');

  let targets;
  if (only) {
    // Naming an entry is the one way to bring back a thumbnail that was
    // dropped by hand.
    targets = matching(sites, only);
  } else {
    targets = sites.filter(site => {
      const known = thumbs[site.url];
      if (known && known.failed === REMOVED_BY_HAND) return false;
      if (everything || !known) return true;
      return retryFailed && !hasCapture(known);
    });
  }
  return targets.slice(0, positiveInteger('--limit', targets.length || 1));
}

function matching(sites, text) {
  const needle = text.toLowerCase();
  return sites.filter(site => site.name.toLowerCase().includes(needle) || site.url.toLowerCase().includes(needle));
}

// Deletes the image and leaves a record saying it was deliberate. Deleting the
// file alone would be undone by the next run, which sees an entry with no
// thumbnail and takes one.
function drop(sites, thumbs, dir, text) {
  const dropped = [];
  for (const site of matching(sites, text)) {
    const known = thumbs[site.url];
    if (hasCapture(known)) fs.rmSync(path.join(dir, known.file), { force: true });
    thumbs[site.url] = { failed: REMOVED_BY_HAND, capturedAt: today() };
    dropped.push(site.name);
  }
  return dropped;
}

// Drops what no longer belongs: a record for a delisted URL, and any file in
// thumbs/ nothing points at. Every one of those is bytes in a public repository
// for a site the directory no longer lists.
function prune(sites, thumbs, dir) {
  const listed = new Set(sites.map(site => site.url));
  let removed = 0;
  for (const url of Object.keys(thumbs)) {
    if (listed.has(url)) continue;
    delete thumbs[url];
    removed++;
  }
  const wanted = new Set(Object.values(thumbs).filter(hasCapture).map(known => known.file));
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (wanted.has(name)) continue;
    fs.rmSync(path.join(dir, name), { force: true });
    removed++;
  }
  return removed;
}

function save(thumbs, dir) {
  writeThumbs(thumbs);
  const captures = Object.values(thumbs).filter(hasCapture);
  const bytes = captures.reduce((sum, known) => {
    const file = path.join(dir, known.file);
    return sum + (fs.existsSync(file) ? fs.statSync(file).size : 0);
  }, 0);
  // The manifest is written on every save, not only the last one. An
  // interrupted run would otherwise leave a hash that describes a file that is
  // no longer there, and the lint would fail on a run that did nothing wrong.
  record('thumbs', {
    file: THUMBS_FILE,
    command: 'npm run update:thumbs',
    sources: ['a headless Chrome screenshot of each entry URL, scaled and encoded by ffmpeg'],
    fetchedAt: new Date().toISOString(),
    entries: Object.keys(thumbs).length,
    covered: captures.length,
    failed: Object.keys(thumbs).length - captures.length,
    bytes
  });
  return { covered: captures.length, bytes };
}

async function main() {
  const sites = JSON.parse(fs.readFileSync(path.join(ROOT, 'sites.json'), 'utf8'));
  const thumbs = readThumbs();
  const dir = path.join(ROOT, THUMB_DIR);

  if (process.argv.includes('--drop')) {
    const text = argumentAfter('--drop');
    if (!text) throw new Error('--drop needs the text to look for');
    const dropped = drop(sites, thumbs, dir, text);
    if (dropped.length) save(thumbs, dir);
    console.log(dropped.length
      ? `Dropped the thumbnail for ${dropped.join(', ')}. ${dropped.length === 1 ? 'It stays' : 'They stay'} without one until you name ${dropped.length === 1 ? 'it' : 'them'} with --only.`
      : `No entry has "${text}" in its name or URL.`);
    return;
  }

  const targets = chooseTargets(sites, thumbs);
  const concurrency = positiveInteger('--concurrency', 2);

  if (!targets.length) {
    const pruned = prune(sites, thumbs, dir);
    // Saved even when nothing changed, so the manifest hash is brought back in
    // step after a hand edit to thumbs.json.
    if (pruned || fs.existsSync(path.join(ROOT, THUMBS_FILE))) save(thumbs, dir);
    console.log(`Nothing to capture${pruned ? `; removed ${pruned} stale record${pruned === 1 ? '' : 's'} or file${pruned === 1 ? '' : 's'}` : ''}. Pass --all to take every screenshot again, or --retry-failed for the ones recorded as failed.`);
    return;
  }

  const ffmpeg = findFfmpeg();
  const visitor = await learnVisitor();
  console.log(`Skipping any page that shows this connection's address, provider or town (${visitor.answered} of ${VISITOR_SOURCES.length} IP services answered).`);
  fs.mkdirSync(dir, { recursive: true });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'coolsites-thumbs-out-'));
  const chrome = await startChrome({
    profilePrefix: 'coolsites-thumbs-',
    args: [
      `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
      '--hide-scrollbars',
      '--mute-audio',
      '--no-pings',
      '--block-new-web-contents',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-default-apps',
      '--disable-sync',
      '--disable-features=Translate,MediaRouter'
    ]
  });

  const failures = [];
  const transient = [];
  let captured = 0;
  let done = 0;
  let stopping = false;
  let browser;
  const interrupt = () => { stopping = true; };
  process.once('SIGINT', interrupt);

  try {
    browser = await connectBrowser(chrome.webSocketUrl);
    // Headless Chrome says so in its user agent and a good share of the web
    // answers that with a challenge page. This is the same browser without the
    // word, which is the same call the favicon fetch already makes.
    const userAgent = (await browser.send('Browser.getVersion')).userAgent.replace('HeadlessChrome', 'Chrome');
    const taken = new Set(Object.values(thumbs).filter(hasCapture).map(known => known.file));
    const queue = [...targets];

    const worker = async () => {
      while (queue.length && !stopping) {
        const site = queue.shift();
        const previous = thumbs[site.url];
        try {
          const png = await screenshot(browser, site.url, userAgent, visitor.markers);
          const rgba = await samplePixels(ffmpeg, png);
          if (looksBlank(rgba)) throw new CaptureFailure('blank', true);

          const file = hasCapture(previous) ? previous.file : thumbFileFor(site.url, taken);
          taken.add(file);
          // Encoded beside the real directory and moved into place, so a run
          // that dies mid-encode never leaves half an image under a good name.
          const pending = path.join(scratch, file);
          await encodeAvif(ffmpeg, png, pending);
          fs.copyFileSync(pending, path.join(dir, file));
          fs.rmSync(pending, { force: true });

          const hash = Buffer.from(rgbaToThumbHash(SAMPLE.width, SAMPLE.height, rgba)).toString('base64');
          thumbs[site.url] = { file, hash, capturedAt: today() };
          captured++;
        } catch (error) {
          const reason = error instanceof CaptureFailure ? error.reason : `error: ${error.message}`;
          // A picture that already exists outranks a failure to take a new
          // one. The site may be having a bad afternoon.
          if (!hasCapture(previous)) {
            if (error instanceof CaptureFailure && error.definitive) thumbs[site.url] = { failed: reason, capturedAt: today() };
            else transient.push(site.name);
          }
          failures.push(`${site.name} (${reason})`);
        }
        done++;
        process.stdout.write(`\r  ${done}/${targets.length} captured ${captured}`);
        if (done % SAVE_EVERY === 0) save(thumbs, dir);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
  } finally {
    process.off('SIGINT', interrupt);
    if (browser) browser.close();
    chrome.child.kill();
    removeProfile(chrome.profile);
    fs.rmSync(scratch, { recursive: true, force: true });
  }

  process.stdout.write('\n');
  const pruned = prune(sites, thumbs, dir);
  const { covered, bytes } = save(thumbs, dir);

  console.log(`Captured ${captured} of ${targets.length}${stopping ? ' before being interrupted' : ''}; ${covered}/${sites.length} entries have a thumbnail, ${(bytes / 1048576).toFixed(1)}MB of the ${MAX_THUMBS_TOTAL_BYTES / 1048576}MB ceiling${pruned ? `; removed ${pruned} stale` : ''}`);
  if (failures.length) {
    console.log(`No thumbnail for: ${failures.join(', ')}`);
    console.log('Those entries show their initial in the preview view instead.');
  }
  if (transient.length) {
    console.log(`Not recorded as failed, because the failure looked temporary: ${transient.join(', ')}. The next run will try again.`);
  }
}

module.exports = { classifyNavigationError, chooseTargets, prune, drop, REMOVED_BY_HAND };

if (require.main === module) {
  main().catch(error => {
    console.error(error.message || error);
    process.exit(1);
  });
}

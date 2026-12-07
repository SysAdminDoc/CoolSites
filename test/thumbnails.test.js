'use strict';

// The preview view puts a screenshot of every entry in a public repository.
// Three things about that can go wrong without anybody seeing it happen: a
// picture that shows where it was taken from, a file name that reaches outside
// thumbs/, and a set of images that grows past what a repository should carry.
// These hold the code that prevents each one.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');

const { rgbaToThumbHash, thumbHashToRGBA, thumbHashToApproximateAspectRatio } = require('../scripts/lib/thumbhash');
const {
  THUMBS_FILE, THUMB_DIR, MAX_THUMB_BYTES, MAX_THUMBS_TOTAL_BYTES,
  thumbFileFor, isAvif, looksBlank, looksBlocked, looksLikeChallenge, visitorMarkers, mentionsVisitor,
  serializeThumbs, checkThumbs, checkThumbsRecord
} = require('../scripts/lib/thumbnails');
const { classifyNavigationError, chooseTargets, prune, drop, REMOVED_BY_HAND } = require('../scripts/generate-thumbnails.js');

const ROOT = path.resolve(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const FILE_NAME = /^[a-z0-9][a-z0-9.-]{0,90}\.avif$/;

// The smallest thing isAvif accepts: a file type box that names the brand.
const AVIF = Buffer.concat([Buffer.from([0, 0, 0, 28]), Buffer.from('ftypavif', 'latin1'), Buffer.alloc(64)]);

// A picture with something to find in it: dark blue on the left, orange on the
// right, getting lighter towards the bottom.
function picture(width, height) {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const lift = Math.round(60 * y / height);
      const left = x < width / 2;
      rgba[i] = (left ? 20 : 230) + (left ? lift : 0);
      rgba[i + 1] = (left ? 40 : 130) + lift;
      rgba[i + 2] = (left ? 140 : 30) + lift;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

function averageOf(image, fromX, toX) {
  const sum = [0, 0, 0];
  let count = 0;
  for (let y = 0; y < image.h; y++) {
    for (let x = fromX; x < toX; x++) {
      const i = (y * image.w + x) * 4;
      sum[0] += image.rgba[i];
      sum[1] += image.rgba[i + 1];
      sum[2] += image.rgba[i + 2];
      count++;
    }
  }
  return sum.map(value => value / count);
}

const HASH = rgbaToThumbHash(96, 60, picture(96, 60));
const HASH_TEXT = Buffer.from(HASH).toString('base64');

function withTempRoot(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coolsites-thumbs-test-'));
  fs.mkdirSync(path.join(root, THUMB_DIR));
  try {
    return run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function withArguments(flags, run) {
  const original = process.argv;
  process.argv = [original[0], 'generate-thumbnails.js', ...flags];
  try {
    return run();
  } finally {
    process.argv = original;
  }
}

function lint() {
  try {
    execFileSync(process.execPath, ['scripts/lint-data.js'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { passed: true, output: '' };
  } catch (error) {
    return { passed: false, output: (error.stdout || '') + (error.stderr || '') };
  }
}

test('a hash is small and decodes back to roughly the picture it came from', () => {
  assert.ok(HASH.length >= 5 && HASH.length <= 25, `a ThumbHash is 5 to 25 bytes, got ${HASH.length}`);
  assert.ok(Math.abs(thumbHashToApproximateAspectRatio(HASH) - 96 / 60) < 0.25, 'the hash should remember the shape');

  const decoded = thumbHashToRGBA(HASH);
  assert.equal(decoded.w, 32);
  assert.ok(decoded.h >= 18 && decoded.h <= 21, `a 96x60 picture should decode near 32x20, got ${decoded.w}x${decoded.h}`);
  assert.equal(decoded.rgba.length, decoded.w * decoded.h * 4);

  const left = averageOf(decoded, 0, 12);
  const right = averageOf(decoded, 20, 32);
  assert.ok(left[2] > left[0] + 40, `the left side was blue, decoded as ${left.map(Math.round)}`);
  assert.ok(right[0] > right[2] + 80, `the right side was orange, decoded as ${right.map(Math.round)}`);
  for (let i = 3; i < decoded.rgba.length; i += 4) assert.equal(decoded.rgba[i], 255, 'an opaque picture decodes opaque');
});

test('the decoder in the page agrees with the one that is tested here', () => {
  // The page loads no script files, so it carries its own copy. A copy that
  // drifted would paint the wrong blur under every card and nothing would fail.
  const match = /\/\/ thumbhash-decoder:start\n([\s\S]*?)\/\/ thumbhash-decoder:end/.exec(INDEX);
  assert.ok(match, 'index.html should carry the decoder between its two markers');
  assert.match(match[1], /Evan Wallace/, 'the copy in the page keeps the credit');
  const pageDecoder = new Function(`${match[1]}\nreturn thumbHashToRGBA;`)();

  const translucent = picture(40, 40);
  for (let i = 3; i < translucent.length; i += 8) translucent[i] = 90;
  const hashes = [
    HASH,
    rgbaToThumbHash(60, 96, picture(60, 96)),
    rgbaToThumbHash(50, 50, picture(50, 50)),
    rgbaToThumbHash(40, 40, translucent)
  ];
  const thumbsPath = path.join(ROOT, THUMBS_FILE);
  if (fs.existsSync(thumbsPath)) {
    for (const record of Object.values(JSON.parse(fs.readFileSync(thumbsPath, 'utf8'))).slice(0, 40)) {
      if (record.hash) hashes.push(new Uint8Array(Buffer.from(record.hash, 'base64')));
    }
  }
  for (const hash of hashes) {
    const expected = thumbHashToRGBA(hash);
    const actual = pageDecoder(hash);
    assert.equal(actual.w, expected.w);
    assert.equal(actual.h, expected.h);
    assert.deepEqual([...actual.rgba], [...expected.rgba]);
  }
});

test('a file name never leaves thumbs/, whatever the address looks like', () => {
  const addresses = [
    'https://example.com',
    'https://www.example.com/',
    'https://github.com/vostride/agent-qa',
    'https://example.com/../../etc/passwd',
    'https://example.com/a/..%2F..%2Fb',
    'https://example.com/?q=<script>&x=1#frag',
    'https://EXAMPLE.com/Some/Path.HTML',
    'https://xn--bcher-kva.example/',
    'https://example.com/' + 'long/'.repeat(60),
    'https://example.com/....',
    'https://example.com/con.avif/..\\..\\x'
  ];
  for (const address of addresses) {
    const file = thumbFileFor(address);
    assert.match(file, FILE_NAME, `${address} became ${file}`);
    assert.equal(path.basename(file), file, `${file} should be a bare file name`);
    assert.ok(!file.includes('..'), `${file} should not contain a parent reference`);
  }
  assert.equal(thumbFileFor('https://github.com/vostride/agent-qa'), 'github.com-vostride-agent-qa.avif');
  assert.equal(thumbFileFor('https://www.example.com/'), 'example.com.avif');
});

test('two addresses that flatten to the same name get different files', () => {
  const taken = new Set();
  const first = thumbFileFor('https://example.com/a/b', taken);
  taken.add(first);
  const second = thumbFileFor('https://example.com/a-b', taken);
  taken.add(second);
  const third = thumbFileFor('https://example.com/a_b', taken);
  assert.equal(new Set([first, second, third]).size, 3, `${first}, ${second} and ${third} should all differ`);
  for (const file of [first, second, third]) assert.match(file, FILE_NAME);
});

test('only a real AVIF counts as one', () => {
  assert.equal(isAvif(AVIF), true);
  assert.equal(isAvif(Buffer.concat([Buffer.from([0, 0, 0, 28]), Buffer.from('ftypavis', 'latin1'), Buffer.alloc(8)])), true);
  assert.equal(isAvif(Buffer.from('\x89PNG\r\n\x1a\n0000IHDR', 'latin1')), false, 'a PNG renamed to .avif is still a PNG');
  assert.equal(isAvif(Buffer.concat([Buffer.from([0, 0, 0, 28]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(8)])), false);
  assert.equal(isAvif(Buffer.from('<html>Not found</html>')), false);
  assert.equal(isAvif(Buffer.alloc(0)), false);
});

test('a page that rendered as one flat colour is not a screenshot', () => {
  const flat = new Uint8Array(96 * 60 * 4).fill(255);
  assert.equal(looksBlank(flat), true, 'an all-white capture is a page that did not load');
  const dark = new Uint8Array(96 * 60 * 4);
  for (let i = 0; i < dark.length; i += 4) { dark[i] = 13; dark[i + 1] = 17; dark[i + 2] = 23; dark[i + 3] = 255; }
  assert.equal(looksBlank(dark), true, 'so is an all-dark one');
  assert.equal(looksBlank(picture(96, 60)), false);
  assert.equal(looksBlank(new Uint8Array(0)), true);
});

test('a challenge page is recognised by its title and an article about one is not', () => {
  for (const title of ['Just a moment...', 'Attention Required! | Cloudflare', 'Access Denied', 'Verifying you are human', '403 Forbidden', '  Security check']) {
    assert.equal(looksBlocked(title), true, title);
  }
  for (const title of ['How Cloudflare decides you need a moment', 'Robots and the people who build them', 'Example Tool', '']) {
    assert.equal(looksBlocked(title), false, title);
  }
});

test('a challenge that keeps the site\'s own title is still a bot wall', () => {
  const challenges = [
    'Example Search\nEnter the characters seen in the image below:\nAnswer\nSubmit',
    'Example\n\nVerify you are human by completing the action below.',
    "Example - Sign in\nI'm not a robot\nPrivacy  Terms",
    'Our systems have detected unusual traffic from your computer network.',
    'Please complete the CAPTCHA to continue',
    'Verifying the device... The requested content will be available after verification.',
    'Checking your browser before accessing the site.'
  ];
  for (const text of challenges) assert.equal(looksLikeChallenge(text), true, text);

  // A page that has something to say is the site, whatever words are in it.
  const article = `How a captcha works. ${'Sites ask you to verify you are human for several reasons, and this guide goes through them. '.repeat(12)}`;
  assert.ok(article.length > 600);
  assert.equal(looksLikeChallenge(article), false, 'an article about captchas is not a challenge');
  for (const text of ['A free tool for converting images. No account needed.', 'Robots and the people who build them', '', undefined]) {
    assert.equal(looksLikeChallenge(text), false, String(text));
  }
});

// Addresses reserved for documentation, so nothing here is anybody's.
const VISITOR = {
  addresses: ['203.0.113.57', '2001:db8:1234:5678:9abc:def0:1234:5678'],
  hostnames: ['pool-203-0-113-57.metro.dsl.example.net'],
  places: ['Springfield', '62704', 'Ely'],
  networks: ['AS64500 Example Broadband of America, Inc.', 'Example Broadband']
};

test('a page that shows where the screenshot was taken from is caught', () => {
  const markers = visitorMarkers(VISITOR);
  const leaks = [
    'Your IP address is 203.0.113.57',
    'Your network is 203.0.113.0/24',
    'Host: pool-203-0-113-57.metro.dsl.example.net',
    'PTR 57.113.0.203.in-addr.arpa',
    'Your IPv6: 2001:DB8:1234:5678:9ABC:DEF0:1234:5678',
    'Network 2001:db8:1234:5678::/64',
    'Served from metro.dsl.example.net',
    'Weather for Springfield right now',
    'Stores near 62704',
    'ISP: Example Broadband of America Inc',
    'You are on EXAMPLE BROADBAND',
    'Origin AS64500'
  ];
  for (const text of leaks) assert.ok(mentionsVisitor(text, markers), `should have caught: ${text}`);
});

test('a page that shows none of it is left alone', () => {
  const markers = visitorMarkers(VISITOR);
  const clean = [
    'A free tool for converting images. No account needed.',
    'Look up any IP address, for example 198.51.100.24 or 2001:db8:ffff::1',
    'Rely on our network of 200 servers',
    'Version 203.0 released',
    ''
  ];
  for (const text of clean) assert.equal(mentionsVisitor(text, markers), null, `should not have matched: ${text}`);
  // Three letters match by accident in half the web, so they are never a marker.
  assert.ok(!markers.includes('ely'));
  assert.ok(markers.every(marker => marker.length >= 4), 'no marker is short enough to match by chance');
});

test('with nothing known about the connection there is nothing to match', () => {
  assert.deepEqual(visitorMarkers({}), []);
  assert.deepEqual(visitorMarkers({ addresses: [undefined, ''], hostnames: [null], places: [''], networks: [undefined] }), []);
  assert.equal(mentionsVisitor('anything at all', []), null);
});

function validSet(root) {
  fs.writeFileSync(path.join(root, THUMB_DIR, 'example.com.avif'), AVIF);
  return {
    'https://example.com': { file: 'example.com.avif', hash: HASH_TEXT, capturedAt: '2026-12-07' },
    'https://blocked.example': { failed: 'blocked', capturedAt: '2026-12-07' }
  };
}

test('a consistent set of thumbnails passes', () => {
  withTempRoot(root => {
    assert.deepEqual(checkThumbs({ thumbs: validSet(root), root }), []);
  });
  withTempRoot(root => {
    assert.deepEqual(checkThumbs({ thumbs: {}, root }), [], 'no thumbnails at all is a complete state');
  });
});

test('a record whose entry moved waits for the next capture run instead of failing lint', () => {
  // Fixing a URL in sites.json leaves the old record behind. The page never
  // looks it up and update:thumbs prunes it, so a URL fix should not have to
  // wait for Chrome and ffmpeg.
  withTempRoot(root => {
    const thumbs = validSet(root);
    fs.writeFileSync(path.join(root, THUMB_DIR, 'moved.example.avif'), AVIF);
    thumbs['https://moved.example'] = { file: 'moved.example.avif', hash: HASH_TEXT, capturedAt: '2026-12-07' };
    assert.deepEqual(checkThumbs({ thumbs, root }), []);
    // Its image is still held to the same rules as any other.
    fs.writeFileSync(path.join(root, THUMB_DIR, 'moved.example.avif'), '<html>');
    assert.ok(checkThumbs({ thumbs, root }).some(problem => /moved\.example\.avif: not an AVIF image/.test(problem)));
  });
});

test('each way a thumbnail set can be wrong is reported', () => {
  const cases = [
    ['a name that points outside thumbs/', (thumbs) => { thumbs['https://example.com'].file = '../index.avif'; }, /plain lower-case \.avif name/],
    ['a name with a directory in it', (thumbs) => { thumbs['https://example.com'].file = 'a/b.avif'; }, /plain lower-case \.avif name/],
    ['a name that is not an AVIF', (thumbs) => { thumbs['https://example.com'].file = 'example.com.png'; }, /plain lower-case \.avif name/],
    ['an image that is not on disk', (thumbs) => { thumbs['https://other.example'] = { file: 'other.example.avif', hash: HASH_TEXT, capturedAt: '2026-12-07' }; }, /does not exist/],
    ['a file that is not really an AVIF', (thumbs, root) => { fs.writeFileSync(path.join(root, THUMB_DIR, 'example.com.avif'), '<html>'); }, /not an AVIF image/],
    ['an image over the per-image ceiling', (thumbs, root) => { fs.writeFileSync(path.join(root, THUMB_DIR, 'example.com.avif'), Buffer.concat([AVIF, Buffer.alloc(MAX_THUMB_BYTES)])); }, /per-image ceiling/],
    ['an image nothing points at', (thumbs, root) => { fs.writeFileSync(path.join(root, THUMB_DIR, 'leftover.avif'), AVIF); }, /nothing in thumbs\.json points at this file/],
    ['two entries sharing one image', (thumbs) => { thumbs['https://other.example'] = { ...thumbs['https://example.com'] }; }, /already the thumbnail for/],
    ['a hash that is not a ThumbHash', (thumbs) => { thumbs['https://example.com'].hash = 'not base64!'; }, /not a ThumbHash/],
    ['a hash that is too short', (thumbs) => { thumbs['https://example.com'].hash = 'AAAA'; }, /not a ThumbHash/],
    ['a date that is not a date', (thumbs) => { thumbs['https://example.com'].capturedAt = 'yesterday'; }, /YYYY-MM-DD/],
    ['a failure with no reason', (thumbs) => { thumbs['https://blocked.example'].failed = ' '; }, /has to say why/],
    ['a failure that also names an image', (thumbs) => { thumbs['https://blocked.example'].file = 'example.com.avif'; }, /cannot also name an image/],
    ['a record that is not an object', (thumbs) => { thumbs['https://blocked.example'] = 'blocked'; }, /must be an object/]
  ];
  for (const [what, breakIt, expected] of cases) {
    withTempRoot(root => {
      const thumbs = validSet(root);
      breakIt(thumbs, root);
      const problems = checkThumbs({ thumbs, root });
      assert.ok(problems.some(problem => expected.test(problem)), `${what} should be reported, got: ${JSON.stringify(problems)}`);
    });
  }
  withTempRoot(root => {
    assert.match(checkThumbs({ thumbs: [], root })[0], /must be an object/);
  });
});

test('the whole set has a ceiling as well as each image', () => {
  withTempRoot(root => {
    const thumbs = {};
    const image = Buffer.concat([AVIF, Buffer.alloc(MAX_THUMB_BYTES - AVIF.length)]);
    const needed = Math.floor(MAX_THUMBS_TOTAL_BYTES / image.length) + 1;
    for (let n = 0; n < needed; n++) {
      fs.writeFileSync(path.join(root, THUMB_DIR, `site-${n}.example.avif`), image);
      thumbs[`https://site-${n}.example`] = { file: `site-${n}.example.avif`, hash: HASH_TEXT, capturedAt: '2026-12-07' };
    }
    const problems = checkThumbs({ thumbs, root });
    assert.equal(problems.length, 1, `only the total should be over: ${JSON.stringify(problems.slice(0, 3))}`);
    assert.match(problems[0], /over the 12MB ceiling/);
  });
});

test('the manifest count the page relies on has to be right', () => {
  const thumbs = {
    'https://example.com': { file: 'example.com.avif', hash: HASH_TEXT, capturedAt: '2026-12-07' },
    'https://blocked.example': { failed: 'blocked', capturedAt: '2026-12-07' }
  };
  assert.deepEqual(checkThumbsRecord({ thumbs, record: { covered: 1 } }), []);
  assert.match(checkThumbsRecord({ thumbs, record: { covered: 2 } })[0], /covered says 2, thumbs\.json holds 1/);
  assert.match(checkThumbsRecord({ thumbs, record: {} })[0], /covered says undefined/);
  // A record with no file behind it would make the page offer an empty view.
  assert.match(checkThumbsRecord({ thumbs: null, record: { covered: 500 } })[0], /which is not there/);
  assert.deepEqual(checkThumbsRecord({ thumbs: null, record: undefined }), [], 'no thumbnails and no record is a complete state');
});

test('one record per line, sorted, so a refresh diffs as the lines that changed', () => {
  const text = serializeThumbs({
    'https://b.example': { failed: 'blocked', capturedAt: '2026-12-07' },
    'https://a.example': { file: 'a.example.avif', hash: HASH_TEXT, capturedAt: '2026-12-07' }
  });
  const lines = text.trimEnd().split('\n');
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^ {2}"https:\/\/a\.example": \{/);
  assert.match(lines[2], /^ {2}"https:\/\/b\.example": \{/);
  assert.deepEqual(Object.keys(JSON.parse(text)), ['https://a.example', 'https://b.example']);
  assert.equal(serializeThumbs({}), '{}\n');
});

test('a failure is only recorded when it is a fact about the site', () => {
  for (const text of ['net::ERR_NAME_NOT_RESOLVED', 'net::ERR_CERT_DATE_INVALID', 'net::ERR_SSL_PROTOCOL_ERROR']) {
    assert.equal(classifyNavigationError(text).definitive, true, text);
  }
  for (const text of ['net::ERR_CONNECTION_RESET', 'net::ERR_TIMED_OUT', 'net::ERR_INTERNET_DISCONNECTED']) {
    assert.equal(classifyNavigationError(text).definitive, false, `${text} is this minute's weather, not the site's condition`);
  }
  assert.equal(classifyNavigationError('net::ERR_NAME_NOT_RESOLVED').reason, 'err_name_not_resolved');
});

const SITES = [
  { name: 'Alpha', url: 'https://alpha.example' },
  { name: 'Beta', url: 'https://beta.example' },
  { name: 'Gamma', url: 'https://gamma.example' },
  { name: 'Delta', url: 'https://delta.example' }
];

test('a run picks up what nobody has tried and leaves the rest', () => {
  const thumbs = {
    'https://alpha.example': { file: 'alpha.example.avif', hash: HASH_TEXT, capturedAt: '2026-12-07' },
    'https://beta.example': { failed: 'blocked', capturedAt: '2026-12-07' },
    'https://gamma.example': { failed: REMOVED_BY_HAND, capturedAt: '2026-12-07' }
  };
  const names = flags => withArguments(flags, () => chooseTargets(SITES, thumbs).map(site => site.name));
  assert.deepEqual(names([]), ['Delta']);
  assert.deepEqual(names(['--retry-failed']), ['Beta', 'Delta']);
  assert.deepEqual(names(['--all']), ['Alpha', 'Beta', 'Delta']);
  assert.deepEqual(names(['--all', '--limit', '2']), ['Alpha', 'Beta']);
  assert.deepEqual(names(['--only', 'gamma']), ['Gamma'], 'naming an entry is how a dropped thumbnail comes back');
  assert.throws(() => names(['--limit', 'lots']), /whole number/);
});

test('a thumbnail dropped by hand stays dropped', () => {
  withTempRoot(root => {
    const dir = path.join(root, THUMB_DIR);
    fs.writeFileSync(path.join(dir, 'alpha.example.avif'), AVIF);
    const thumbs = { 'https://alpha.example': { file: 'alpha.example.avif', hash: HASH_TEXT, capturedAt: '2026-12-01' } };

    assert.deepEqual(drop(SITES, thumbs, dir, 'ALPHA'), ['Alpha']);
    assert.equal(fs.existsSync(path.join(dir, 'alpha.example.avif')), false, 'the image is deleted');
    assert.equal(thumbs['https://alpha.example'].failed, REMOVED_BY_HAND);
    assert.equal(thumbs['https://alpha.example'].file, undefined);
    assert.deepEqual(checkThumbs({ thumbs, root }), [], 'what is left is a set the lint accepts');

    // The reason it was dropped is usually still true. A refresh that put it
    // back would undo a decision nobody was asked about.
    const again = withArguments(['--all'], () => chooseTargets(SITES, thumbs).map(site => site.name));
    assert.ok(!again.includes('Alpha'), 'a full refresh must not bring it back');
    assert.deepEqual(drop(SITES, thumbs, dir, 'no such entry'), []);
  });
});

test('delisting an entry takes its thumbnail with it', () => {
  withTempRoot(root => {
    const dir = path.join(root, THUMB_DIR);
    for (const name of ['alpha.example.avif', 'delisted.example.avif', 'stray.avif']) fs.writeFileSync(path.join(dir, name), AVIF);
    const thumbs = {
      'https://alpha.example': { file: 'alpha.example.avif', hash: HASH_TEXT, capturedAt: '2026-12-07' },
      'https://delisted.example': { file: 'delisted.example.avif', hash: HASH_TEXT, capturedAt: '2026-12-07' }
    };
    assert.equal(prune(SITES, thumbs, dir), 3, 'one record and two files');
    assert.deepEqual(Object.keys(thumbs), ['https://alpha.example']);
    assert.deepEqual(fs.readdirSync(dir), ['alpha.example.avif']);
  });
});

test('the thumbnails in the repository are ones the lint accepts', () => {
  const thumbs = JSON.parse(fs.readFileSync(path.join(ROOT, THUMBS_FILE), 'utf8'));
  assert.deepEqual(checkThumbs({ thumbs, root: ROOT }), []);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'cache-manifest.json'), 'utf8'));
  assert.deepEqual(checkThumbsRecord({ thumbs, record: manifest.thumbs }), []);
  assert.ok(manifest.thumbs.covered > 0, 'the preview view needs at least one thumbnail to be offered');
});

test('npm run lint refuses an image nothing points at', () => {
  // The lint is what stands between a stray file and a public repository's
  // history, so this goes through the real command and not the function.
  const stray = path.join(ROOT, THUMB_DIR, 'zz-lint-probe.avif');
  try {
    fs.writeFileSync(stray, AVIF);
    const result = lint();
    assert.equal(result.passed, false, 'a file with no record must fail the lint');
    assert.match(result.output, /zz-lint-probe\.avif: nothing in thumbs\.json points at this file/);
  } finally {
    fs.rmSync(stray, { force: true });
  }
  assert.equal(lint().passed, true, 'and the repository lints clean once it is gone');
});

test('npm run lint refuses a manifest that miscounts the thumbnails', () => {
  const manifestPath = path.join(ROOT, 'cache-manifest.json');
  const original = fs.readFileSync(manifestPath, 'utf8');
  try {
    const manifest = JSON.parse(original);
    manifest.thumbs.covered += 1;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const result = lint();
    assert.equal(result.passed, false);
    assert.match(result.output, /thumbs\.covered says/);
  } finally {
    fs.writeFileSync(manifestPath, original);
  }
});

test('a packaged copy carries the thumbnails', () => {
  // The manifest that announces them is covered in cache-provenance.test.js.
  execFileSync(process.execPath, ['scripts/package-release.js'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const dist = path.join(ROOT, 'dist');
  assert.equal(fs.readFileSync(path.join(dist, THUMBS_FILE), 'utf8'), fs.readFileSync(path.join(ROOT, THUMBS_FILE), 'utf8'));
  assert.deepEqual(fs.readdirSync(path.join(dist, THUMB_DIR)).sort(), fs.readdirSync(path.join(ROOT, THUMB_DIR)).sort());
  // The page decodes the blur with ThumbHash code repeated inline in
  // index.html, and its MIT licence asks for the notice in every copy.
  assert.equal(fs.readFileSync(path.join(dist, 'NOTICE'), 'utf8'), fs.readFileSync(path.join(ROOT, 'NOTICE'), 'utf8'));
});

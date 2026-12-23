# Changelog

All notable changes to CoolSites will be documented in this file.

## Unreleased

### Fixed

- Opening the site no longer deletes the offline copies of other sites hosted at the same address.

## [v2.5.0] - 2026-12-07

### Added

- **A preview view with a screenshot above each card.** It's a third button next to grid and list. The compact grid stays the default, and if you never open the preview you download nothing for it. Each picture is a 480x300 AVIF of a few kilobytes that loads as it scrolls into view, and until it arrives the card shows a blur decoded from a [ThumbHash](https://github.com/evanw/thumbhash) (Evan Wallace's work, credited in `NOTICE`, which packaged copies now carry too). The screenshots are taken locally with `npm run update:thumbs` and committed, so no screenshot service sees what anyone's browsing. A page gets no picture when it sits behind a bot wall, renders blank or prints the visitor's own address or town, and its card shows the site's initial instead.

### Fixed

- **A packaged copy hid every star count.** `npm run package` left `cache-manifest.json` out of `dist/`, and the page won't show a count it can't date. The package includes the manifest now.
- **Star counts had gone missing from every card.** The cached counts were last fetched on September 5, and the page hides them once they're more than 90 days old. They've been fetched again.
- **UniGetUI was listed twice.** WingetUI was its old name, and that entry's link had started returning a 404. There's one entry now, pointing at the project's new home at Devolutions, and searching for WingetUI still finds it. The directory has 585 sites.
- **PuTTY linked to a site that isn't PuTTY's.** putty.org has never belonged to PuTTY's author, and since July 2025 it's shown unrelated content. The entry links to the author's own PuTTY page now.
- **Five entries said they were closed source while pointing straight at their own repository.** Fail2ban, PhoneInfoga, public-apis, Awesome Windows 11 and FMHY SafeGuard all read `openSource: false`, so the open-source-only filter hid tools whose code is one click away. Each license was read from the project's own repository before the flag changed. Agent QA keeps `openSource: false` and now says why. It's source-available under FSL-1.1-ALv2, which the OSI hasn't approved, and each release converts to Apache-2.0 after two years.
- **A permanent redirect a curator has looked at no longer gets reported forever.** Six entries land on a locale or marketing path where the address on file is the better one to publish. `tools.pdf24.org` sends an English reader to `/en/` and a German one to `/de/`, so storing either would pick a language for everybody. A new `acceptedRedirect` field names the reviewed destination, and the checker reports `ok` while the redirect still goes there. The field names the destination rather than muting the entry, so if Red Hat changes the tracking parameter on the Ansible redirect, or a site moves a second time, it gets reported again. That took the flagged list from twenty entries to two.

- **Eight more entries were repointed or resolved.** Plex, Soundtrap, Lens and Seerr (formerly Overseerr) had all moved. LibRedirect's project domain stopped resolving while its GPL extension kept being developed, so the entry is the repository now. Algorithm Visualizer's hosted demo has refused every connection for weeks. Its MIT repository has 48,700 stars and is still there, so the entry points at the source and says the demo is gone. crt.sh answers again on its own. Krea.ai loads fine in a browser and only fails for the checker, whose Node runtime rejects the site's response headers as oversized, so it carries a `checkDisabled` sentence saying so. An entry the checker skips no longer shows a stale warning that re-running could never clear.

- **Six entries pointed at products that had changed hands or changed names.** Each redirect was followed on 2026-09-05 and the destination read before anything moved. SpiderFoot's site now lands on the corporate page of the company that bought it, so the entry points at the MIT project instead. Gitpod's company trades as Ona and sells something else now, while the AGPL project kept the name and is still actively developed, so the entry is the source you can host instead of the service you sign into. Phidata is Agno. Chatbot Arena is Arena AI, its third brand. Poolside FM is Poolsuite. Maltego's community-edition page is gone but the free tier isn't, so it stays under the name the company actually uses. Every old name survives as a keyword, so searching for Phidata or Poolside FM still finds them.
- A project gets one entry. Stirling PDF and tldr pages were each listed twice, once by homepage and once by repository, which inflated the count and showed the same tool twice in a combined view. An optional `repository` field now carries both addresses on one entry, and lint treats `url` and `repository` as one address space, so a second entry for a listed project fails it.

### Changed

- **The rules a submission is judged against are written down.** The two submissions this repository turned down were judged against reasons made up in the reply thread, which isn't fair to anyone who spends time on one. The README now states the free-tier floor with the example that prompted it, a six-month minimum age, what "still maintained" means in months, that affiliation has to be disclosed, and that a self-submission should also propose two entries the submitter has no stake in. The submission form asks for the first release date and the affiliation, and links the rules. The policy lives in the README instead of a `CONTRIBUTING.md` because this repository keeps its documentation in the README.

- **Tags are a shared vocabulary now, and everything else an entry is about moved to `keywords`.** 586 entries had grown 836 distinct tags, 639 of them shared by fewer than three sites, and four terms were listed twice under two spellings ("open source" and "open-source", "package manager" and "package-manager", "metasearch" and "meta-search", "command line" and "command-line"). A facet list shaped like that reads as a second description, and you can't browse by it. It was the thing standing between the directory and tag filtering.

  The four pairs were merged into whichever spelling was already more common. Whatever survives a floor of three entries is now `tags.json`, a 196-term list, and `tags` may only contain terms from it. The other 783 tag uses moved to a new `keywords` field and weren't deleted. Search reads tags and keywords at the same weight, so no entry became harder to find, and the compare view still shows both. 42 entries share no term with three others and carry keywords alone.

  Adding a tag is now a deliberate edit to a shared file. Lint fails if an entry uses a tag that isn't in the vocabulary, if a vocabulary tag falls below the floor, if the same word is in both fields, if two spellings of one term both get in, or if the file is unsorted.

### Fixed

- **Three assertions in the browser suite could fail on a busy machine and pass on a rerun.** All three read a value before it had stopped moving. The contrast probe waited a flat 300ms after switching theme, so under load it read a color partway through the change. The diagnostics panel was read while the service worker was still registering, and since the panel renders once, "registering" is what it said. The 375px layout probe measured before the web fonts applied, so it measured the fallback font instead of the one a reader sees. Each failed about one run in fifteen, and a failure like that teaches people to rerun until green instead of looking. The contrast probe now polls until two reads in a row agree on a value that has already moved off the previous theme's. It runs under an eight-times CPU throttle, which makes the old fixed delay fail every run instead of one in fifteen. Ten runs in a row under that throttle passed. The overflow assertion also names the widest boxes now, since "something overflows" gives nobody anything to act on.

### Added

- **The cached data now says how old it is, and the page stops repeating it once it's too old.** `stars.json` and `favicons.json` are copies of somebody else's data, and a copy with no date looks the same as a fresh one. A new `cache-manifest.json` records the command that wrote each, the sources it read, when the run finished, how many records it holds, how many fetches failed, and a SHA-256 of the file. The hash matters most. A manifest with only a date would still read "fetched today" after a hand edit, so lint compares the hash and the record count and fails when either changed without a refresh. `npm run update:stars` also records whether it ran with a token, because without one it stops at the first 403 and writes a partial refresh dated today. Past 90 days the cards show no star count at all and the diagnostics panel says why. A cache with no manifest record is treated as undatable.

- **A badge listed projects can put on their own site.** `badge.svg` is one static file with no font to fetch and no reference to anything outside itself, so a project that embeds it costs its own readers nothing and tells no third party who visited. Both halves paint their own background, which keeps it readable on a white page and a black one. The README has the HTML and the Markdown to paste.

- **Search takes operators.** A quoted `"command line"` matches the phrase literally and in that order. `#dns` matches the tag exactly, so it never means `dnssec` the way typing the word does, and `#"open source"` reaches the two thirds of the vocabulary that have a space in them. A leading `-` excludes, so `-windows` drops anything that mentions it and `-#torrent` drops a whole tag. They combine. Anything that isn't an operator is read as words, so a dash typed mid-thought, a lone `#` or a quote you haven't closed yet narrows nothing instead of emptying the page, which matters when results update as you type. A plain query ranks the same as before.

- **Tags are a way to browse now.** The rail has a tag facet built from the 196-term vocabulary, an "Alternative to" facet over the products entries replace, and a count on every one of them. Facets combine with AND, so picking self-hosted and then docker narrows twice, and every count is measured against the list as it already stands instead of the whole directory. A chip that promises 12 delivers 12. A term that would leave the reader with nothing isn't offered, which is what makes the AND safe. Selections ride in the URL as `tags=` and `alt=`, sorted so two people who narrowed to the same thing get the same link. A strip above the results shows what's on, with a remove button on each and one control that clears them all. Search ranking is untouched, since a facet filters the ranked list and doesn't reorder it.

- **The directory now says when each link was last checked.** `npm run check:links` could always tell a dead page from a bot wall, and always threw the answer away. Pass `--write` and it records `linkStatus` and `lastCheckedAt` on every entry it reached. Cards show the date, anything that didn't answer normally says what happened, and a **Link issues** filter collects them into a shareable URL. The first full run found 525 fine, 18 temporary redirects, 23 bot walls, 16 permanently moved, one timeout, two errors and one that's really gone.

  It records what it saw and passes no verdict. Nothing else in an entry moves, and `lastCheckedAt` is kept apart from `lastReviewedAt` on purpose. A check says the URL answered, and a review says a person opened the page and confirmed the entry still describes it. If a write would fail lint it's rolled back instead of left for whoever pulls next. `checkDisabled` takes a sentence explaining why an entry is skipped, for the hosts that refuse every automated request however politely it asks.

- **`favicons.json` is 28% smaller.** It ships in full on every visit, so it's the largest single thing a reader waits for, and four icons made up 21% of it (a 58KB multi-resolution `.ico`, a 46KB PNG, a 43KB `.ico` and a 20KB one). The generator asks Google for a 32px icon, but Google has none for a long tail of domains, and the fallbacks hand back whatever the site has. `npm run update:favicons` now decodes anything oversized in the headless Chrome that already runs the tests, redraws it at 32px and keeps whichever of WebP or PNG is smaller, but only when the result actually shrank. It went from 827KB to 593KB across 525 domains, and the largest raster icon dropped from 58KB to 3KB. SVG is skipped, because rasterizing a vector throws away the reason to keep it. An 8KB per-icon ceiling and a 700KB file ceiling now fail lint instead of warning.

- **`script-src` no longer allows every inline script on the page.** It carried `'unsafe-inline'`, which lets the page's own scripts and an injected one run equally. Each inline script is now listed by SHA-256 digest, computed by `npm run generate` as its last step so the digests cover the scripts as they ship. Moving the JavaScript to files would have worked too, but it would have cost the single-file build, and hashes don't. Checked by injecting an unhashed script into a local copy and watching the browser refuse it.

  `style-src` took longer. A hash covers a whole `<style>` element but not a `style=""` attribute, and there were 28 of those across the two pages. Covering them needs `'unsafe-hashes'`, which isn't an improvement, so the attributes came out of the markup instead (see the `style-src` entry below).

  `npm run package` now refuses to write a build whose policy doesn't match its own scripts. Otherwise that failure is silent. The page loads and does nothing, because the browser won't run JavaScript the policy doesn't name.

- **A shared link shows a card instead of a bare URL.** Both pages now carry `og:image`, its dimensions, alt text and `twitter:card: summary_large_image`, pointing at a committed `social-card.png`. `node scripts/generate-social-card.js` renders it in headless Chrome from an HTML card with the repository's own fonts inlined, so it needs no network, image library or design tool. It carries no site count on purpose, since a number on the card would mean rewriting a 114KB binary on every commit that adds an entry.

- **`sitemap.xml` and `robots.txt`.** The build writes the sitemap. Its `lastmod` is the date of the freshest entry, not the moment the build ran, because a timestamp that moves whenever someone regenerates a feed teaches a crawler to stop trusting the field. Both pages also declare a canonical URL, which neither did before. A test checks that the advertised card really exists at the size the pages claim, since a scraper that fetches `og:image` and gets a 404 renders worse than one that finds nothing.

- **A security contact, in the README.** The repository keeps its documentation in the README by design, so there's no `SECURITY.md`. The README says what's in scope, that the cached favicons are the interesting surface, and that the sites the directory links to aren't in scope, because they belong to other people and a listing isn't an endorsement.

- **Back and Forward work.** A filtered view was shareable but not navigable. Every render replaced the history entry instead of adding one, so pressing Back after narrowing a search left the site entirely. Changing a category, a sort, a view or a metadata filter now adds a history entry, and Back restores the controls as well as the grid, without a reload that would lose the scroll position. Typing works differently on purpose. The first character of a search pushes an entry and the rest of the word replaces it, so one Back leaves the whole search instead of removing one letter at a time.

- **The icon cache remembers what it failed to find.** Thirteen domains have no icon and never will, and since only successes were recorded, every refresh retried all thirteen and spent four requests each to learn what the last run already knew. An entry is now a data URI, `false` for a domain that was checked and has none, or absent for one nobody has looked at. `--retry-missing` asks again for the recorded absences.

- **A removal leaves a record.** `removed.json` holds the address, the date and the reason, and lint refuses to re-add anything in it, matching the same way duplicate URLs do so a trailing slash can't sneak one back in. Deleting a row by itself leaves nothing a contributor can read before opening a pull request, and then somebody proposes the same site again in good faith and gets turned down for a reason nobody wrote down. Reversing a decision means deleting the record. There's no flag to switch a tombstone off, because that would be a second state to reason about, and git keeps the history either way.

- **The GitHub description said 588 sites while the directory held 586.** `scripts/lib/metadata.js` keeps every count inside the repository in step and lint proves it on every build, but nothing covered anything outside the working tree. So the first place most people read about this project was the one place that check didn't reach. `npm run sync:repo` sets the description and topics from the same source the README badges use, `--check` reports a difference without changing anything, and running it twice changes nothing.

- **The only structured data on the site described a feature that no longer exists.** It was a `WebSite` with a `SearchAction`, which drove Google's sitelinks search box until Google retired it on 2024-11-21. Both pages now carry a generated `CollectionPage` with an `ItemList`. The directory lists its 30 categories, each pointing at the filtered view that serves them, and the collections page lists its five. `npm run build` generates it from `categories.json` and `collections.json`, so nobody can hand-edit it into disagreeing with the data, and lint fails if it drifts.

  It lists categories instead of every entry on purpose. A `ListItem` claims that a page exists at that address, and this site publishes no page for an individual entry, since those addresses belong to other people. Listing them under our own `ItemList` would claim pages we don't serve.

- Removed `.lighthouserc.json`. It set performance, accessibility, SEO and best-practices thresholds, and nothing in the repository ran Lighthouse (no dependency, no script, no workflow). Wiring it up needs `@lhci/cli`, and the dependency-free rule fails the build over that. A threshold file that nothing enforces looks like a check and is worse than no file. Real tests cover most of what it asked for now. The performance number isn't covered, and that's on the roadmap.

- **Twenty more entries were open source and said otherwise.** The forge rule added earlier only sees an entry whose own URL is a repository, which misses every project with a real website. A pass fetched the pages of all 285 closed-source entries, pulled the GitHub links out of each, ranked them by how closely the repository name matched the entry, and read the license. The twenty are Playwright, Node-RED, DevDocs, CyberChef, Compiler Explorer, LMMS, Carbon, JSONCrack, Responsively, ExplainShell, DNSViz, addy.io, Bundlephobia, httpbin, NGINXConfig, OSINT Framework, QuickRef.ME, Mozilla's SSL config generator, and two curated lists under open content licenses. Each now carries a `repository`, so the claim can be checked and the star badge works, and `openSource: true` is 321 of 586 instead of 301.

  Six pages linked a repository that isn't the product at all, which is why this wasn't automated. Dwitter, Hackaday and The Odin Project all link New Relic's browser agent. Twelve more link a repository GitHub can't classify, and reading those licenses is on the roadmap instead of being guessed at. degoogle keeps `openSource: false` and now says why. The repository is archived and carries no license, so the list is readable but not reusable.

- **A card says when the author has stopped.** `stars.json` records whether each repository is archived and when it was last pushed, next to the star count it already kept. A star count tells you how popular something was, and these tell you whether anyone's still there, which is what this audience asks first. Cards show "Archived" when the author has said so themselves, which beats any threshold guessed from dates. `npm run update:stars` prints the entries that have crossed the twelve-month mark in the README's rules. There were seven, and several are finished more than abandoned, which is why the rule says go and look instead of delete.

- **The whole directory exports as OPML.** `feeds/directory.opml` carries every entry grouped by category, linked from the page head and the footer and cached for offline use. OPML is what the webring and blogroll world reads, and it lets somebody take this list somewhere else instead of only looking at it here. No outline carries an `xmlUrl`. OPML usually holds feed subscriptions, so a reader that sees one will try to poll it, and most of these sites have no feed at all.

- **The policy has no `'unsafe-inline'` left in it.** `style-src` now lists a SHA-256 for every inline stylesheet, the same way `script-src` does. That had to wait until the 28 style attributes were out of the markup, because a hash covers a whole `<style>` element and never a `style=""` attribute, and covering attributes needs `'unsafe-hashes'`, which the spec's own wording calls unsafe. Checked by injecting an unhashed stylesheet into a local copy and watching the browser refuse it.

- **The embeddable widget works under a strict policy now.** It wrote a `<style>` element into its shadow root, and a shadow root still follows the host page's `style-src`, so any site with a real policy would have shown it unstyled. It uses a constructed stylesheet instead, which is CSSOM and outside CSP entirely, so an embedder doesn't need to allow anything or add a hash. Older engines without constructable stylesheets fall back to the element.

- **The theme menu sits in the right place in browsers without CSS anchor positioning.** Anchor positioning isn't Baseline yet. Firefox doesn't fully support it and Safari on iOS only partly does, so a large minority of readers got a fixed element whose top and right resolved to auto, which put it in the corner instead of under its button. The declarative rules now sit behind an @supports block, and a script places the menu for everyone else, clamped so it can't clip off either edge. Browsers older than the Popover API (Baseline since January 2025) get a hand-driven toggle with the same light dismiss, Escape handling and keyboard behavior, instead of a menu stuck open.

- Lint understands `enum`. Since the validator was written it had accepted any value against one, so a schema that listed the only allowed values was decoration.
- **Every link out to a listed site now carries `rel="nofollow ugc"`.** People buy their way into a directory that passes ranking signal to its entries, and two of the three submissions this repository has received were promotional. Readers won't see any change. It takes away any reason to submit here other than the listing itself, and it needed to be in place before the directory is ever pre-rendered to crawlable HTML. Links to the CoolSites repository and the Wayback Machine are ours and stay plain.
- Lint rejects an entry that sits on a source forge and declares `openSource: false` without an `openSourceNote` explaining it. A project site published through GitHub Pages deliberately isn't treated as a repository, so a project that publishes through Pages isn't asked for a note it doesn't owe.
- The legacy-import ratchet is exact now, no longer a ceiling. Slack between the recorded number and the real one left room to file a new entry under the import date and dodge the provenance rule, and `npm run review` now lowers the recorded number itself as entries get checked.
- `npm run update:stars` follows `repository` where it's set, because an entry's main link is often the project's own site while the code lives on GitHub.

## [v2.4.0] - 2026-08-25

### Added

- **A diagnostics panel at `?debug=1`.** It reports the app version, where the data came from and how old it is, the service worker state, which caches exist and how much they hold, and every error since the page loaded. Copy the report or clear the caches and reload, both from the panel. It reads this browser and shows you what it found: nothing is sent anywhere, and it never opens without the parameter. Service worker failures and data fetches that fell back to a default used to go to `console.warn` and vanish, so a self-hosted copy stuck on an old cache looked exactly like a healthy one.
- **`npm run check:links`**, which walks every URL in `sites.json` and writes a report to `work/link-check.json`. It takes about a minute for the whole directory and never touches `sites.json`. The reason it exists in this shape is the distinction a naive checker gets wrong: a 403 from a bot wall, a permanent redirect, an expired certificate and a real 404 all look like failure, and only two of them mean the entry is broken. Before calling anything dead it asks again with a browser user agent and downgrades to `blocked` if that works, because bot walls hand back 404s and 503s just as readily as 403s. On the directory as it stands: 523 fine, 16 permanently moved, 27 bot walls, 2 genuinely gone.
- **A content security policy that actually reaches you.** The policy used to live only in the nginx config that shipped with the Docker image, which meant the real deployment on GitHub Pages ran with no policy at all. It now travels in a `<meta>` tag on both pages, so it applies wherever the site is hosted. `frame-ancestors` is deliberately left out because browsers ignore it in a meta tag, and claiming it there would be pretending to a protection the page doesn't have.
- A `Referrer-Policy` of `strict-origin-when-cross-origin`, so following a link off the directory no longer leaks the full URL you came from.
- **A documented set of security headers for anyone self-hosting**, and `npm run serve` now sends them so local development matches. Three of them cannot travel in a meta tag: `X-Content-Type-Options`, `Permissions-Policy`, and `frame-ancestors`. GitHub Pages sends no headers at all, so the hosted copy can be framed by anyone. That was true before this release too, but it was never written down anywhere.
- Tests that gate all of the above: one drives a real browser and fails if the policy blocks anything the app does, four check the policy itself for drift between pages, wildcard hosts, and `unsafe-inline` turning up somewhere it wasn't reviewed.

### Fixed

- **The "recent" sort and the feeds were alphabetical order with a timestamp attached.** 587 of 588 entries carried the same date, because that is when they were imported in bulk, not when anyone looked at them. Sorting by it produced 587 ties broken by name, and the Atom feed published 49 of its 50 items with an identical timestamp. Entries now distinguish `updatedAt` (the text changed) from `lastReviewedAt` (a person checked it), the feeds carry only entries with a real review behind them, and `npm run lint` refuses future dates, reviews dated before the change they reviewed, and any new entry filed under the import date. The schema had been rejecting `lastReviewedAt` outright, so the field the code already read could never have been used.
- **The offline notice claimed the whole directory had been reviewed** on a date that was really just the newest entry's. It says what it means now.
- **Dates displayed a day early west of Greenwich.** A bare `YYYY-MM-DD` parses as UTC midnight and was then formatted in local time.
- **Bookmarks and groups can be reordered from the keyboard.** Arranging the dock was drag-only, so anyone not using a mouse could build groups but never order them. `Alt` plus left or right moves a bookmark inside its group, `Alt` plus up or down moves it to the next group, and `Alt` plus any arrow reorders a group when focus is on one of its header buttons. Every move announces what happened and focus follows what moved. Also nudged the dock buttons to 32px and the group colour swatches from 26px to 32px.
- **Red text failed WCAG AA on a hovered card in four themes**, between 3.98:1 and 4.39:1 in oled, nord, dracula and solarized, and on the light theme's secondary surface at 4.32:1. The contrast gate had only been checking that colour against two of the four surfaces it actually lands on, so none of it showed up. All five are retuned and the gate now covers every surface.

### Changed

- **The directory is now a browse workspace.** Bookmarks stay in the fixed rail beside the category and metadata filters. Search and results use the remaining width, and the denser three-column grid keeps more useful choices above the fold.
- **Collections now opens one focused starting point at a time.** The selected set gets a full member list with local favicons and descriptions. The remaining sets stay visible as compact selectors, with collection search and the same responsive rail used by the directory.
- **Both pages share one visual system.** The rebuilt header, wider navigation rail, tighter card geometry and compact controls follow the same dark workspace direction on desktop and phones.
- **The embeddable widget follows the reader's theme instead of always being dark**, and a host page can repaint it through `--coolsites-*` custom properties. It also documents its attributes for the first time, carries its contract version in `data-version`, gives its region an accessible name and a live region, caps `data-limit` instead of trusting it, and names what went wrong when a category doesn't exist, a request times out, or the reader is offline. A `data-target` that matches nothing now warns in the console rather than rendering silently into the wrong place.
- **Ten entries now point where the project actually lives.** Every destination was confirmed by opening it and reading the page, not by trusting the redirect: llamafile and Trilium Notes moved GitHub org, jq moved off GitHub Pages to `jqlang.org`, DocuSeal went from `.co` to `.com`, Paint.NET dropped the `getpaint` prefix, VeraCrypt moved from `.fr` to `.io`, Runway dropped the `ml`, `terraform.io` retired into the HashiCorp developer portal, the Mozilla Observatory moved into MDN, and Cloudflare reorganised its tunnel docs. Redirects that only add a locale or a marketing path were deliberately left alone, since the URL on file is the better canonical address.
- **`npm run update:favicons` reads the page's own `<link rel="icon">`** when the icon services and a bare `/favicon.ico` all come up empty, which took the cache from 520 to 525 of 539 domains. It asks the entry's real URL rather than the domain root, which is what finds icons on project pages hosted under a path. The 14 still missing declare no icon in their HTML at all.
- Refreshed `favicons.json` and `stars.json` for the domains and repos that changed. One icon was dropped on the way: `sonic-pi.net` had been serving a macOS alias file as an icon, and the magic-byte check now catches it.

### Removed

- **Docker support.** The `Dockerfile`, `.dockerignore` and the nginx configs are gone. Building the image for the first time turned up the reason to be suspicious of it: `try_files ... /index.html` answered every missing path with a 200 and a copy of the homepage, so `/CLAUDE.md` and `/Dockerfile` looked like real pages to a crawler. CoolSites has no client-side routing and needs no rewrite rule. Copy the files into any document root instead, which the README now explains.

## [v2.3.0] - 2026-08-25

A full audit pass. The short version: search actually narrows now, the layout no longer overflows on a phone, the page makes no third-party requests at all, text clears WCAG AA in every theme, and the build refuses to ship a stale number.

### Fixed

- **Search returned most of the directory.** A query was matched as a subsequence of the description, so "rss" returned 579 of 588 entries, "pdf" 292 and "vpn" 246. Every word now has to match, typo tolerance is limited to the name, and short fields carry the weight. When nothing matches literally, a relaxed pass covers plurals and typos and the results are labelled "closest matches".
- **Cards overflowed the viewport on phones.** A card could not shrink below its footer row, so at a 320px viewport it rendered 388px wide and the overflow was silently clipped.
- **The header clipped its own GitHub link on a phone**, so it could not be tapped.
- **A new browser could never import bookmarks.** The dock collapsed to nothing with no bookmarks, and Import lives inside it.
- **`?cat=a"]` broke the page.** The category from the URL went into a CSS selector unescaped and threw, leaving no cards at all.
- **Search highlighting split HTML entities.** Searching for "&" produced `&amp;` on screen, and only the first word of a multi-word query was ever highlighted.
- **Shuffle reshuffled on every keystroke and every "show more"**, so the list changed under you.
- **Arrow keys focused the bookmark star**, so Enter bookmarked the card instead of opening it.
- **Escape did not clear the search box** the way the shortcut panel and this README said it did, and once it did, cancelling a modal wiped the search behind it.
- **Removing a bookmark or deleting a group was unrecoverable.** Both now offer Undo, which restores the entry, the group and the filter you were looking at.
- **The dock header disagreed with the chips below it** when a bookmarked site left the directory.
- **Copy as Markdown threw** on an insecure origin instead of falling back.
- **Every render leaked the previous one.** Two IntersectionObservers kept strong references to detached cards.
- **The service worker cached error responses**, so one 404 during a deploy could be served offline afterwards. A single failed asset also aborted the whole precache.
- **`npm run package` corrupted the minified build** when a script block contained `$&`, `` $` `` or `$1`, and it never copied `collections.html`, so the Collections link was broken in every packaged release.
- **The local server served `.git` and `.env`**, because the repository is its document root.
- **The Docker image copied working notes, tests and package metadata into the web root.**

### Added

- **One source of truth for the version and the counts.** `scripts/lib/metadata.js` derives them from `package.json` and the data, rewrites the page metadata, hero line, manifest, service worker cache name and the README badges and category table, and `npm run lint` fails when any of it has drifted. Twelve strings said 590 sites when there were 588.
- **The data lint validates against the declared JSON schemas**, rejects duplicate and canonical-collision URLs, checks the generated feeds match the data, and checks the submission form's category dropdown against `categories.json`.
- **A palette test** that checks every text token against the page, the card and the hovered card in all nine themes, and a browser probe that measures what is actually rendered.
- **An nginx config for the Docker image** with a content security policy, per-type caching and a healthcheck, on a digest-pinned base.
- **Loading, error, empty and offline states on the Collections page**, which also follows the theme you picked in the directory instead of forcing dark.

### Fixed after review

A second adversarial pass over the audit itself found eight more defects, six of them introduced by the audit:

- A favicon that would not decode wiped the whole dock chip, taking its label, link and remove button. One shipped icon triggered it: a domain served a macOS alias file as an icon. The favicon cache now checks magic bytes rather than trusting the media type.
- Escape closing the theme menu still cleared the search box.
- Copying a URL or opening a random site silently cancelled a pending Undo.
- Undo put a bookmark back in the wrong slot, and overwrote a filter chosen after the removal.
- The Undo button vanished after seven seconds even while focused.
- Picking a group colour threw focus out of the dialog and killed the arrow keys.
- The Docker image served its own nginx config from the web root, and the dotfile deny sat after the file-type rules so a dotfile ending .json slipped past.

### Changed

- **No third-party requests.** Favicons are inlined at build time for 520 of 539 domains; the rest render the site initial. The page no longer tells Google which entry you are looking at.
- **Contrast.** Muted, secondary and accent text were below WCAG AA on the page, the card and the hovered card in all nine themes. Category badges were unreadable in light mode, at worst 1.23:1. The badge now carries its colour in a dot and its label in the theme's text colour.
- **Keyboard and screen reader.** The group colour picker is a real radio group, hover-only controls appear on focus, the comparison table has a caption and scoped headers, the theme menu reports which theme is selected, and the chip remove button is reachable and no longer 15px.
- **Ceilings are enforced when you hit them**, not silently applied on the next load.
- **The README describes what the code does**, including the commands, the data files and the Docker path.
- Rewrote the 49 site descriptions that used an em dash as a clause separator.

## [v2.2.1] - 2026-08-24

### Added
- Add Agent QA to Dev Tools (submitted in #8 by @pranshuchittora), bringing the directory to 590 sites.
- Add `npm run serve` for a supported local HTTP development server.

### Fixed
- Sync the hardcoded 589-site count in the browser test, page metadata, manifest, and hero copy with the new total.
- Hide closed native dialogs instead of displaying them over the directory on first load.
- Pre-cache the directory's JSON data, collections page, widget, and feeds for offline reloads.

## [v2.1.1] - 2026-06-25

### Fixed
- Update LibRedirect URL from dead GitHub Pages to `libredirect.manerakai.com`
- Update Greenshot URL from `getgreenshot.org` (SSL broken) to `greenshot.org`
- Update Yacht URL from `yacht.sh` (404) to `dev.yacht.sh`
- Update Stirling-PDF URL from `stirlingtools.com` (expired cert) to `stirlingpdf.io`

### Removed
- HashKiller (site down, 522 origin failure)
- SmallDev.tools (domain expired, DNS dead)
- Hitomi Downloader (GitHub repo deleted/DMCA'd)
- Anna's Archive (domain seized, DNS unreachable)

### Fixed
- Link check workflow: remove invalid `--exclude-mail` flag (not supported in lychee v0.23.0)

## [v2.1.0] - 2026-06-16

### Added
- Per-entry `openSource` and `requiresAuth` metadata across all 593 sites
- Toggle filters for open source only and no account required views
- URL persistence for metadata filters via `oss=1` and `noauth=1`

## [v2.0.0] - 2026-06-15

### Added
- Fuzzy search with match highlighting and relevance-ranked results
- Sort modes: A-Z, Z-A, Shuffle (persisted in URL)
- 10 themes: OLED Dark, Catppuccin Mocha, Dracula, Rosé Pine, Nord, GitHub Dark, Midnight Blue, Solarized Dark, Light, System
- Bookmarks v2: star sites, organize into color-coded groups, drag-and-drop reorder
- Bookmark export/import (JSON)
- Shareable URL state (`?q=&cat=&sort=&view=`)
- Keyboard navigation: arrows between cards, Enter/Shift+Enter to open, `/` to search, `?` for shortcut help
- Copy filtered list as Markdown
- Random site button
- Web Share API integration
- Wayback Machine link on every card
- Back-to-top button
- Skip-to-content link
- Open Graph and Twitter Card meta tags
- JSON-LD structured data (WebSite + SearchAction)
- Inline SVG favicon
- `<noscript>` fallback message
- View Transitions API for filter changes (progressive enhancement)
- GitHub Issue form template for site submissions
- Lighthouse CI workflow
- Weekly dead-link checker via lychee-action

### Changed
- Card redesign: compact layout with inline favicon, hover-reveal overflow actions
- Hero section tightened for faster content access
- Grid gap and card sizing refined for denser, more scannable layout
- Description clamped to 2 lines
- Toast notifications: debounced, fade transition
- Sort dropdown: styled for dark themes
- Category badge colors: light-theme contrast overrides for WCAG AA
- Card entry animations: `@starting-style` replaces `@keyframes` + inline delays
- Card actions: delegated event listeners replace inline onclick handlers

### Fixed
- Self-XSS via bookmark group names (escHtml sanitization)
- Clipboard API fallback for insecure contexts
- Toast timer accumulation on rapid actions
- Dock sticky position (56px → 64px to match header height)
- meta theme-color updates dynamically per theme
- Defensive localStorage JSON parsing prevents crash on corrupted data
- Import validation: malformed bookmark entries are skipped instead of corrupting state
- Blanket `var(--transition)` replaced with targeted property transitions

### Accessibility
- ARIA roles, labels, and live regions on all interactive elements
- `prefers-reduced-motion` media query
- `:focus-visible` indicators across all themes
- `@media (forced-colors: active)` for Windows High Contrast
- Filter buttons: `aria-pressed` state
- View toggles: `aria-pressed` state
- Bookmark buttons: `aria-pressed` + descriptive labels
- Results count: `aria-live="polite"`
- Modal: native `<dialog>` with focus return
- Touch targets: 40px minimum on mobile

### Removed
- Dead CSS variables: `--transition`, `--bg-glass`, `--noise-opacity`
- Card preview placeholder (180px gray box replaced by compact inline favicon)

## [v1.0.0] - 2026-03-04

- Initial release: 470 sites across 25 categories
- Single-file HTML directory with search, category filters, grid/list views
- OLED dark theme with glassmorphism

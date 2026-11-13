# How it was measured

Everything here can be re-run with the commands at the end. Every number in `RESULTS.md` and
`results/report.html` is computed by `bench/report.js` from the raw files in `results/`;
nothing is typed in by hand.

## Setup

- Machine: MacBook Pro 14", M3 Pro, 18 GB, macOS 27.2.1.
- Lightpanda 1.0.3, `lightpanda-aarch64-macos` from the official GitHub release, sha256 checked
  (`7afaf67e…f1d1`). Telemetry off on every call: `LIGHTPANDA_DISABLE_TELEMETRY=true`.
- Google Chrome 157.0.8103.78 (the installed app), headless.
- Pages: `urls.txt`, 26 public pages picked from the pages coding agents on this Mac had fetched
  (Claude Code's WebFetch records). One turned out to be a 404 for every browser and is left out.

## How each browser is started

Every page gets a fresh browser process, the way a command-line fetch tool would run.

**Lightpanda**

```
LIGHTPANDA_DISABLE_TELEMETRY=true lightpanda fetch --dump html --obey-robots --block-private-networks <url>
```

**Chrome** is launched with the flags Puppeteer adds by default, copied from Puppeteer's source
(`packages/puppeteer-core/src/node/ChromeLauncher.ts`, `defaultArgs()`, commit
`15816772ad01431b976ff1bb052456a0aa9ecd0b`). The list is in `bench/chrome-flags.js`. Plus
`--dump-dom` and a new empty `--user-data-dir` for every run (no cache, no cookies).

Why these flags: launched bare (`--headless --no-first-run --no-default-browser-check`), Chrome on a
fresh profile downloads its own components and talks to Google services every time. Measured
through the proxy: 2.9 MB on an empty page, against 53 KB with Puppeteer's flags. That work has
nothing to do with the page and made Chrome look slower and heavier than it is in real use.

**Chrome, GPU off**: the same, plus `--disable-gpu`. Puppeteer does not add it by default; it is
here as the lightest Chrome that still gets the pages.

## Two settings

- **default**: as they come. Both write the page out at the `load` event; Lightpanda waits at most 5 s.
- **tuned** (used for the headline numbers):
  - Lightpanda: `--wait-until networkidle --wait-ms 10000 --block-urls *static.cloudflareinsights.com*`
  - Chrome: `--virtual-time-budget=10000`

Why tuned: pages built with JavaScript (Apple's docs, Material Design) are not done at `load`, so
both browsers often returned the empty page shell. And with `--obey-robots`, Lightpanda asks the
host of every third-party script for its robots.txt; on 4 pages the request to Cloudflare's
analytics host never came back and the page waited for the 5 s cap (seen in Lightpanda's debug
log; blocking that one script brought those pages from 5.1 s to 0.7–2.0 s).

## Order of work, per page

1. 3 rounds. In each round every browser reads the page once; a different browser goes first each
   round, so none always meets a cold server or CDN. These are the **timing runs**: nothing else
   runs and nothing watches memory.
2. One **memory run** per browser, with the sampler on (below).
3. One Lightpanda run with `--dump markdown`, to see what an agent would be handed.

Before the pages: each browser opens `about:blank` 5 times (**start-up**).
After the pages: all 26 pages with 4 and then 8 workers, each browser twice (a timing pass with
nothing watching, then a memory pass).

## Formulas

| Value | How it is computed | Code |
|---|---|---|
| Time of one run | wall clock from spawning `/usr/bin/time -l <browser …>` to its exit: start-up, network, the page's JavaScript and writing the page out | `bench/run.js` `fetchOnce` |
| Time of a page | median of its 3 timing runs | `bench/report.js` `stat` |
| Headline time | median over the pages that all three browsers got in every run (22) | `bench/report.js` |
| Start-up | median of 5 `about:blank` runs | `bench/run.js`, `bench/report.js` |
| "The page" part of the time | headline time − start-up | report page, time chart |
| Lightpanda memory | "peak memory footprint" printed by `/usr/bin/time -l`: the exact lifetime peak of its one process; median of the 3 timing runs | `timeStats`, `stat` |
| Chrome memory | highest "Summary Footprint" from `footprint` over the whole process tree (the `time` wrapper left out), sampled in the memory run: `ps` for the tree, then `footprint`, then 100 ms wait | `Sampler.loop` |
| Memory by kind | at the sample with the highest total: each process's own footprint, grouped by its command line (`--type=renderer`, `gpu-process`, utility sub-type) | `Sampler.loop`, `chromeKind` |
| Ratio | per page, Chrome memory ÷ Lightpanda memory; reported as median, smallest and largest | `bench/report.js` |
| Got the page | exit code 0, within the 30 s limit, and at least half the text of the longest version any browser produced for that page in either setting | `got` |
| Text | the dumped DOM with `<script>` and `<style>` removed, tags removed, entities turned into spaces, whitespace collapsed; count of characters | `textOf` |
| Downloaded | bytes through a local HTTP CONNECT proxy, per host (TLS is not opened: hosts and bytes, not URLs) | `bench/network.js` |
| Browser's own | hosts the same setup contacts while it opens an empty local page that takes 3 s to answer (3 runs); bytes to those hosts | `bench/network.js` |
| Page's site / other sites | same site as the page (last two labels of the host name) / everything else | `bench/network.js` |

`footprint(1)`, from its manual: when given several processes it "will de-duplicate
multiply-mapped objects" and prints "a summary of total de-duplicated footprint". That summary is
what is used for Chrome, so memory shared between its processes is counted once.

## Checks on the method

- **Sampling misses short peaks.** On Lightpanda, the same sampling read 81–104% of the exact
  peak. Chrome can only be sampled, so its numbers may be up to about a fifth low. Any error
  favours Chrome.
- **Two ways to add up Chrome.** Adding each process's own peak instead of the de-duplicated total
  differed by 1.8% at the median, 27.8% at most (Material Design, where the processes peaked at
  different times). The de-duplicated total is used.
- **RSS is not used.** Summing `ps` RSS over Chrome's processes gave about 1 GB per page, twice the
  footprint, because every process counts the shared pages again.
- **Watching slows the browsers.** With memory sampled hard, both browsers ran slower (Chrome
  1.7 s → 2.1 s on one page). So timing runs are never watched, and the demo samples every 300 ms.
- **No other traffic from Lightpanda.** With telemetry off, fetching a slow local page, the only
  connection `lsof` saw was to 127.0.0.1 (`bench/egress-check.js`).
- **Why text lengths differ** (`bench/window-check.js`, `results/window-check.json`). 9 pages
  differed by more than 1% (the two robots.txt refusals left out). Each was read again with the
  exact benchmark commands, changing only Chrome's `--window-size`, 2 runs per setting (runs
  gave the same text every time). Lightpanda does no layout, so a page that builds only what
  fits on screen builds everything there.
  - 6 pages closed with a taller Chrome window (1280×6000; 1280×20000 changed nothing more).
    On 5 the difference was the side menu. On Unity it was the article itself: in the window as
    it comes, Chrome had 3,979 of its 11,328 characters.
  - 5 of those 6 then matched Lightpanda to within 5 characters. On the sixth (Meta's
    computer-use page) 177 characters stayed different, all spaces: without spaces the article
    text is the same. The two browsers ended up with different markup for one code block (a tag
    per token vs a tag per line), and the count puts a space at every tag.
  - 2 pages also needed a wider window (2560×20000) and still did not fully close: Material
    Design (article identical at 2560 wide; a collapsed menu still 557 characters short) and
    Google's developer page (34 characters short).
  - 1 page went the other way: on Stripe's, Chrome had 730 characters more. A diagram drawn with
    React Flow needs element sizes, so Lightpanda never built it; its data is still in the page as
    JSON. The window size made no difference.

## How Lightpanda reports failures (`bench/failure-check.js`)

| Case | Exit | `error` in `--json` |
|---|---|---|
| normal page | 0 | null |
| unknown host | 1 | CouldntResolveHost |
| HTTP 404 | 0 | null (22 with `--fail-on-http-error`) |
| robots.txt says no | 1 | RobotsBlocked |
| private address with `--block-private-networks` | 1 | CouldntConnect (the same as nothing listening) |
| page JavaScript cut off with `--terminate-ms` | 0 | null, partial page |

## Limits and things to know

- **Not measured**: one long-lived Chrome with many tabs over CDP, which would share start-up and
  the browser process across pages.
- **The network varies.** Every number is a median; some pages swing a lot between runs.
- **Two Chrome runs went past the 30 s limit** (promptfoo, once each for Chrome and Chrome GPU off)
  and finished on their own at 45 s instead of being stopped; the cause was not found. Both are
  counted as failed. The kill is now done twice (process tree, and every process with the run's
  profile folder in its command line).
- **Chrome touches a per-user folder** even with a throwaway profile: it tried to read
  `~/Library/Application Support/Google/RLZ/Crashpad/settings.dat` (not there, nothing created).
  In the same folder, `RlzStore.plist` had its `pingTime` updated during the measuring, by this
  headless Chrome or the everyday one; nothing else in it changed.
- Lightpanda's "other sites" bytes are mostly JavaScript from CDNs; it loads no images, CSS or fonts.
- Markdown tokens are estimated at 4 bytes per token.
- Log excerpts kept in `results/` (the `err` fields) have the home folder replaced by `~` and
  clock times taken out. No measured value is changed by this.

## Run it again

```sh
bun bench/run.js urls.txt --profile tuned --runs 3 --parallel 4,8   # about 20 min
bun bench/run.js urls.txt --profile default --runs 3 --parallel ""  # about 15 min
bun bench/network.js urls.txt --profile tuned                       # about 6 min
bun bench/report.js                                                 # RESULTS.md, results/report.html
bun bench/egress-check.js
bun bench/failure-check.js
bun bench/window-check.js                                           # about 5 min
bun bench/text-diff.js <a.html> <b.html>
```

Nothing else should run on the Mac while measuring (the demo included).

# lightpanda-bench

Lightpanda vs headless Chrome on one Mac (M3 Pro), on 26 pages coding agents on it had actually fetched.
One fresh browser per page, 3 runs each. Chrome is launched the way Puppeteer launches it.

- `results/report.html`: charts (open it in a browser; works offline)
- `RESULTS.md`: the same numbers as tables
- `METHOD.md`: every formula, command and check, and what is not measured

## Setup

macOS on Apple silicon, [Bun](https://bun.sh), Google Chrome in `/Applications`, and tmux for the
demo. Lightpanda (AGPL-3.0) is not in this repository; get the same release and check it:

```sh
mkdir -p vendor/lightpanda-1.0.3
curl -fL -o vendor/lightpanda-1.0.3/lightpanda \
  https://github.com/lightpanda-io/browser/releases/download/1.0.3/lightpanda-aarch64-macos
echo "7afaf67e72aee0243e1aec56ceba5d2f200c7f018b065f72e84d44afd75af1d1  vendor/lightpanda-1.0.3/lightpanda" | shasum -a 256 -c
chmod +x vendor/lightpanda-1.0.3/lightpanda
```

## Findings

Medians over the 22 pages all three got every time (tuned settings, see METHOD.md).

- **Memory is the gap.** Per page, Lightpanda used 54 MB; Chrome 464 MB in 7 processes
  (3.4–36× Lightpanda's, median 7.8×). With the GPU off Chrome still used 265 MB (median 4.8×).
- **Chrome's GPU process is the biggest part**: 31–63% of its memory at the peak, in headless
  mode with no screen. Turning it off saved 144–279 MB per page.
- **Speed per page is close.** 2.1 s vs 2.5 s; Lightpanda was faster on 14 of 22 pages. Its lead
  is start-up (24 ms vs 0.6 s); on the page itself Chrome was a little quicker.
- **All 26 pages, 8 at a time**: Lightpanda 11.1 s and 0.55 GB at the peak; Chrome 16.4 s and
  2.9 GB; Chrome with the GPU off 18.8 s and 1.8 GB.
- **Downloads**: Lightpanda loads no images, CSS or fonts: 0.9 MB per page vs Chrome's 4.6 MB.
  Without Puppeteer's flags, Chrome on a fresh profile also downloaded 2.9 MB of its own
  components on every launch.
- **Pages built with JavaScript are not done at `load`.** On Apple's docs and Material Design both
  browsers often returned the page shell; waiting for the network to go quiet fixed it, but some
  pages never go quiet (Lightpanda ran to its 10 s cap on two pages).
- **robots.txt checks stalled Lightpanda** for 5 s on 4 pages: with `--obey-robots` it asked
  Cloudflare's analytics host for robots.txt and got no answer. Blocking that script fixed it.
  Two pages (arXiv, Kenney) refuse it by robots.txt; Chrome does not check robots.txt.
- **Text lengths differ because of the window.** Lightpanda does no layout, so pages that build
  only what fits on screen build everything there. With a taller Chrome window, 6 of the 9 pages
  that differed matched (mostly side menus; on Unity, more than half of the article; on one, the
  only difference left was spaces). Two more needed a wider window too. On one, Stripe's, Chrome had more: a diagram
  that needs element sizes was never built in Lightpanda.
- **Markdown is about a twelfth of the HTML** (median page 309 KB → 16 KB).
- **Silent failures**: a 404 exits 0; JavaScript cut off with `--terminate-ms` exits 0 with a partial page.
- With telemetry off, Lightpanda opened no connection except to the page.

## Demo

Same page(s), two browsers, side by side in tmux: Lightpanda on the left, Chrome (Puppeteer's
flags) on the right, started at the same moment. Each pane shows time, memory, process count,
and at the peak, memory by kind of process.

```sh
demo/side-by-side.sh             # one page built with JavaScript (Apple's docs)
demo/side-by-side.sh --pages 8   # 8 pages at once (demo/pages.txt)
demo/side-by-side.sh <url>       # any page
```

Inside tmux it opens a new window; outside tmux it starts a session and attaches. Press Enter in
a pane to close it. Numbers move a little from run to run; RESULTS.md is the reference. Don't run
the demo while a measurement is running.

## Layout

- `bench/run.js`: timing and memory runs; `bench/network.js`: the counting proxy;
  `bench/report.js` + `bench/report-template.html`: RESULTS.md and the charts.
- `bench/chrome-flags.js`: Puppeteer's default Chrome flags, with their source.
- Checks: `bench/egress-check.js`, `bench/failure-check.js`, `bench/footprint-check.js`,
  `bench/window-check.js`, `bench/text-diff.js`, `bench/dump.js`.
- `urls.txt`: the pages. `vendor/` (the Lightpanda binary) and `tmp/` are not committed.

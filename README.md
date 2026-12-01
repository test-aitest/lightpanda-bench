# lightpanda-bench

## Demo

The video shown in the presentation: the same **8 pages at once**, Lightpanda on the left and
headless Chrome on the right, on the same M3 Pro. Lightpanda 1.0.3; Chrome 157 with Puppeteer's
flags; one run in real time. The recording holds the final frame after the run ends.

https://github.com/user-attachments/assets/7c673ce9-eee1-436d-9019-2f845006ce32

[Watch on Google Drive](https://drive.google.com/file/d/1TJlNBDAZoUremu-w89ISfHh1QLEAWZzz/view)

## Benchmark

Lightpanda 1.0.3 vs headless Chrome 157.0.8103.78 on one Mac (M3 Pro), on 26 pages coding agents
on it had actually fetched. One fresh browser per page, 3 timing runs each, with separate memory
runs. Chrome is launched with Puppeteer's default flags. This is a recorded benchmark of those
versions; see the [presentation demo](#demo) for the side-by-side video.

- [results/report.html](results/report.html): charts (open it in a browser; works offline)
- [RESULTS.md](RESULTS.md): the same numbers as tables
- [METHOD.md](METHOD.md): every formula, command and check, and what is not measured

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

Per-page time and memory are medians over the 22 pages all three got every time, out of 26
tested (one dead link excluded). Tuned settings; see [METHOD.md](METHOD.md). Network figures
are means over the 25 non-dead pages; parallel runs cover all 26 pages.

- **Memory is the gap.** Per page, Lightpanda used 54 MB; Chrome 464 MB in 7 processes
  (3.4–36× Lightpanda's, median 7.8×). With the GPU off Chrome still used 265 MB (median 4.8×).
- **Chrome's GPU process is the biggest part**: 31–63% of its memory at the peak, in headless
  mode with no screen. Turning it off saved 144–279 MB per page.
- **Speed per page is close.** 2.1 s vs 2.5 s; Lightpanda was faster on 14 of 22 pages. Its lead
  is start-up (24 ms vs 0.6 s); on the page itself Chrome was a little quicker.
- **All 26 pages, 8 at a time**: Lightpanda 11.1 s and 0.55 GB at the peak; Chrome 16.4 s and
  2.9 GB; Chrome with the GPU off 18.8 s and 1.8 GB.
- **Downloads (mean)**: Lightpanda loads no images, CSS or fonts: 0.9 MB per page vs Chrome's 4.6 MB.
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
- **Markdown is about a twelfth of the HTML**: the median per-page size ratio is 8%.
  Separately, median file sizes are 309 KB for HTML and 15.6 KB for Markdown.
- **Silent failures**: a 404 exits 0; JavaScript cut off with `--terminate-ms` exits 0 with a partial page.
- With telemetry off, Lightpanda opened no connection except to the page.

## Demo results and reproduction

Values displayed at the end of this recording:

| | Lightpanda | Headless Chrome |
|---|---:|---:|
| Pages completed | 8/8 | 8/8 |
| Elapsed time | 4.4 s | 8.6 s |
| Peak memory | 222 MB | 2,560 MB |
| Maximum process count | 8 | 57 |
| GPU-process memory at the browser's peak | No GPU process | 1,551 MB |

In this run, Chrome took about **2× as long** and used about **11.5× the peak memory**
(Lightpanda used about **91% less memory**). These are the recorded demo values, not the
per-page medians or the 26-page parallel results above. The demo uses the selected pages in
[demo/pages.txt](demo/pages.txt), leaving out pages where Lightpanda reached its wait cap or
was refused by robots.txt. Both browsers run together with memory sampling; the benchmark's
timing passes run separately without the sampler. The demo's check marks mean exit code 0
and nonempty text; the benchmark also checks text length against a reference.

### How this relates to the presentation

The presentation's separate **9.2 → 0.08 GB (about 99% less RAM)** result is from a local test
site using **Lightpanda 1.0.4 vs headless Chrome 157**, averaged over three peak-memory runs.
That workload and its raw data are not included in this repository. It is a different test
from this 8-page recording and the 26-page benchmark here. The presentation's answer-memory,
token and response-time results are also separate application tests.

The GPU row measures the **memory footprint of Chrome's GPU processes**, not GPU utilization
or CPU load. It shows a substantial memory cost even in headless mode; this test does not
isolate how much elapsed time is spent rendering or establish a CPU bottleneck. Lightpanda
skips visual rendering, so tasks needing screenshots or rendered element sizes still need
a rendering browser. The speed advantage depends on the page and workload.

### Run the demo

Same page(s), two browsers, side by side in tmux: Lightpanda on the left, Chrome (Puppeteer's
flags) on the right, started at the same moment. Each pane shows time, memory, process count,
and at the peak, memory by kind of process.

```sh
demo/side-by-side.sh             # one page built with JavaScript (Apple's docs)
demo/side-by-side.sh --pages 8   # 8 pages at once (demo/pages.txt)
demo/side-by-side.sh <url>       # any page
```

Inside tmux it opens a new window; outside tmux it starts a session and attaches. Press Enter in
a pane to close it. Numbers move a little from run to run; [RESULTS.md](RESULTS.md) is the reference. Don't run
the demo while a measurement is running.

Each page starts a fresh browser, including in parallel runs. This does not measure one
long-lived Chrome instance sharing resources across multiple tabs; see [METHOD.md](METHOD.md).

## Layout

- `bench/run.js`: timing and memory runs; `bench/network.js`: the counting proxy;
  `bench/report.js` + `bench/report-template.html`: RESULTS.md and the charts.
- `bench/chrome-flags.js`: Puppeteer's default Chrome flags, with their source.
- Checks: `bench/egress-check.js`, `bench/failure-check.js`, `bench/footprint-check.js`,
  `bench/window-check.js`, `bench/text-diff.js`, `bench/dump.js`.
- `urls.txt`: the pages. `vendor/` (the Lightpanda binary) and `tmp/` are not committed.

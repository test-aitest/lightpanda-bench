# Results

Lightpanda 1.0.3, Google Chrome 157.0.8103.78. MacBook Pro 14", M3 Pro, 18 GB, macOS 27.2.1. How it was measured: METHOD.md. Charts: results/report.html.

26 pages coding agents on this Mac had fetched; 1 dead link left out. 22 pages that all three got every time are used for the medians. Tuned settings (see METHOD.md).

| | Lightpanda | Chrome | Chrome, GPU off |
|---|---|---|---|
| Memory per page (median) | 54.2 MB | 464 MB | 265 MB |
| Chrome ÷ Lightpanda, per page | | 3.4–36x (median 7.8x) | 2.2–26x (median 4.8x) |
| Processes per page | 1 | 7 | 7 |
| Time per page (median) | 2.10 s | 2.53 s | 2.36 s |
| Start-up (about:blank, median of 5) | 24 ms | 598 ms | 538 ms |
| Pages got every time (of 25) | 23 | 24 | 24 |

Lightpanda was faster than Chrome on 14 of 22 pages. Turning Chrome's GPU off saved 144–279 MB per page (median 200); the GPU process was 31–63% of Chrome's memory at its peak.

## Memory by process, at the peak (mean per page, MB)

| | whole browser | GPU | renderer | browser (main) | network, storage, other |
|---|---|---|---|---|---|
| Lightpanda | 59.6 | 0.0 | 0.0 | 0.0 | 0.0 |
| Chrome | 0.0 | 239.3 | 148.1 | 70.2 | 21.4 |
| Chrome, GPU off | 0.0 | 20.0 | 153.5 | 72.1 | 22.1 |

## Downloaded per page (mean KB)

| | page's site | other sites | browser's own | connections |
|---|---|---|---|---|
| Lightpanda | 447 | 440 | 0 | 4.0 |
| Chrome | 1,910 | 2,673 | 83 | 25.2 |
| Chrome, bare launch | 1,913 | 2,677 | 2,928 | 38.9 |

Opening an empty page, the browser alone downloaded: Lightpanda 0 KB, Chrome 53 KB, Chrome bare launch 2,913 KB.

## All 26 pages, several at once

| Workers | Engine | Total time | Peak memory |
|---|---|---|---|
| 4 | Lightpanda | 20.9 s | 369 MB |
| 4 | Chrome | 24.7 s | 1,919 MB |
| 4 | Chrome, GPU off | 22.0 s | 1,351 MB |
| 8 | Lightpanda | 11.1 s | 554 MB |
| 8 | Chrome | 16.4 s | 2,935 MB |
| 8 | Chrome, GPU off | 18.8 s | 1,766 MB |

## What an agent is handed

Median page: HTML 309 KB, Markdown 15.6 KB (8%).

## What went wrong

**As they come (default)**

- developer.apple.com/design/human-interface-guidelines/materi: Lightpanda got it 0 of 3 times; Chrome got it 1 of 3 times; Chrome, GPU off got it 1 of 3 times
- developer.apple.com/documentation/activitykit/displaying-liv: Lightpanda got it 0 of 3 times; Chrome got it 2 of 3 times
- developer.apple.com/documentation/virtualization/running-mac: Lightpanda got it 1 of 3 times; Chrome got it 1 of 3 times; Chrome, GPU off got it 1 of 3 times
- herdr.dev/docs/agents: Lightpanda waited to its 5 s cap
- iterm2.com/documentation-session-status.html: Lightpanda waited to its 5 s cap
- m3.material.io/components/progress-indicators/guidelines: Lightpanda got it 0 of 3 times; Chrome got it 0 of 3 times; Chrome, GPU off got it 0 of 3 times
- iterm2.com/claude-code-integration.html: Lightpanda waited to its 5 s cap
- promptfoo.dev/docs/red-team/owasp-agentic-ai: Lightpanda waited to its 5 s cap
- arxiv.org/abs/2609.11757: Lightpanda refused by robots.txt
- kenney.nl/assets/interface-sounds: Lightpanda refused by robots.txt

**Tuned**

- dev.meta.ai/docs/computer-use: Lightpanda waited to its 10 s cap
- dev.meta.ai/docs/models: Lightpanda waited to its 10 s cap
- promptfoo.dev/docs/red-team/owasp-agentic-ai: Chrome went past the 30 s limit 1 of 3 times; Chrome, GPU off went past the 30 s limit 1 of 3 times
- arxiv.org/abs/2609.11757: Lightpanda refused by robots.txt
- kenney.nl/assets/interface-sounds: Lightpanda refused by robots.txt

Dead link left out: docs.stripe.com/agentic-commerce/testing.

## Every page (tuned)

| Page | LP s | Chrome s | GPU-off s | LP MB | Chrome MB | GPU-off MB | LP got | Chrome got |
|---|---|---|---|---|---|---|---|---|
| developer.apple.com/design/human-interface-guidelines/materi | 2.25 | 2.45 | 2.01 | 49.6 | 439 | 264 | 3/3 | 3/3 |
| developer.apple.com/documentation/activitykit/displaying-liv | 1.86 | 1.57 | 1.84 | 55.3 | 432 | 240 | 3/3 | 3/3 |
| developer.apple.com/documentation/virtualization/running-mac | 2.26 | 1.56 | 1.55 | 80.5 | 431 | 231 | 3/3 | 3/3 |
| code.claude.com/docs/en/hooks | 1.94 | 2.53 | 2.36 | 146.7 | 614 | 408 | 3/3 | 3/3 |
| code.claude.com/docs/en/best-practices | 1.29 | 1.97 | 1.82 | 54.2 | 434 | 230 | 3/3 | 3/3 |
| platform.claude.com/docs/en/build-with-claude/vision | 2.06 | 3.53 | 3.23 | 46.8 | 517 | 309 | 3/3 | 3/3 |
| dev.meta.ai/docs/computer-use | 10.10 | 2.56 | 2.37 | 80.7 | 563 | 385 | 3/3 | 3/3 |
| dev.meta.ai/docs/models | 10.06 | 3.10 | 3.10 | 79.7 | 555 | 379 | 3/3 | 3/3 |
| herdr.dev/docs/agents | 1.35 | 1.60 | 1.57 | 12.8 | 391 | 183 | 3/3 | 3/3 |
| iterm2.com/documentation-session-status.html | 0.87 | 1.32 | 1.57 | 12.0 | 356 | 155 | 3/3 | 3/3 |
| modal.com/docs/guide/webhooks | 2.26 | 3.33 | 3.72 | 66.2 | 464 | 269 | 3/3 | 3/3 |
| docs.baseten.co/development/model-apis/overview | 2.79 | 4.00 | 3.98 | 81.0 | 465 | 254 | 3/3 | 3/3 |
| docs.unity3d.com/ScriptReference/AudioRenderer.html | 4.22 | 3.68 | 3.85 | 172.8 | 591 | 376 | 3/3 | 3/3 |
| m3.material.io/components/progress-indicators/guidelines | 4.49 | 5.97 | 5.78 | 65.9 | 427 | 283 | 3/3 | 3/3 |
| developers.google.com/assistant/interactivecanvas | 5.51 | 3.67 | 3.14 | 63.6 | 489 | 265 | 3/3 | 3/3 |
| lightpanda.io/blog/posts/migrating-our-dom-to-zig | 1.07 | 1.71 | 1.51 | 25.1 | 437 | 205 | 3/3 | 3/3 |
| iterm2.com/claude-code-integration.html | 1.06 | 2.22 | 2.20 | 12.1 | 359 | 162 | 3/3 | 3/3 |
| docs.stripe.com/agentic-commerce/concepts/shared-payment-tok | 2.10 | 5.12 | 3.47 | 19.5 | 698 | 507 | 3/3 | 3/3 |
| genai.owasp.org/resource/owasp-top-10-for-agentic-applicatio | 6.58 | 6.44 | 6.26 | 49.0 | 585 | 306 | 3/3 | 3/3 |
| promptfoo.dev/docs/red-team/owasp-agentic-ai | 2.36 | 15.71 | 10.95 | 63.2 | 457 | 244 | 3/3 | 2/3 |
| news.ycombinator.com/item?id=49468507 | 0.73 | 1.29 | 1.29 | 10.6 | 346 | 147 | 3/3 | 3/3 |
| github.com/lightpanda-io/browser/issues/4284 | 1.33 | 2.62 | 2.52 | 104.7 | 502 | 292 | 3/3 | 3/3 |
| huggingface.co/meta-llama/Llama-Prompt-Guard-2-86M | 2.59 | 1.52 | 1.57 | 51.5 | 468 | 271 | 3/3 | 3/3 |
| arxiv.org/abs/2609.11757 | 0.09 | 0.89 | 0.94 | 10.6 | 368 | 180 | robots.txt | 3/3 |
| kenney.nl/assets/interface-sounds | 0.76 | 3.11 | 3.36 | 10.6 | 373 | 173 | robots.txt | 3/3 |

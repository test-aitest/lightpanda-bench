// How Chrome is launched in every measurement.
//
// AUTOMATION_FLAGS are the flags Puppeteer adds by default when it launches headless Chrome,
// copied from puppeteer/puppeteer packages/puppeteer-core/src/node/ChromeLauncher.ts,
// defaultArgs(), commit 15816772ad01431b976ff1bb052456a0aa9ecd0b (headless: true,
// extensions off). Without them, a fresh profile makes Chrome download its own components
// and talk to Google services on every launch (about 2.9 MB per page here), which has
// nothing to do with the page.
// Left out: --remote-debugging-* and about:blank (Puppeteer drives Chrome over CDP;
// here --dump-dom does the work).

export const AUTOMATION_FLAGS = [
  "--allow-pre-commit-input",
  "--disable-background-networking",
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-breakpad",
  "--disable-client-side-phishing-detection",
  "--disable-component-extensions-with-background-pages",
  "--disable-crash-reporter",
  "--disable-default-apps",
  "--disable-dev-shm-usage",
  "--disable-hang-monitor",
  "--disable-infobars",
  "--disable-ipc-flooding-protection",
  "--disable-popup-blocking",
  "--disable-prompt-on-repost",
  "--disable-renderer-backgrounding",
  "--disable-search-engine-choice-screen",
  "--disable-sync",
  "--enable-automation",
  "--export-tagged-pdf",
  "--force-color-profile=srgb",
  "--generate-pdf-document-outline",
  "--metrics-recording-only",
  "--no-first-run",
  "--password-store=basic",
  "--use-mock-keychain",
  "--disable-features=Translate,AcceptCHFrame,MediaRouter,OptimizationHints,WebUIReloadButton,WebUIOmniboxPopup,WebUIOmniboxAimPopup,ProcessPerSiteUpToMainFrameThreshold,IsolateSandboxedIframes",
  "--enable-features=PdfOopif",
  "--headless=new",
  "--hide-scrollbars",
  "--mute-audio",
  "--disable-extensions",
];

// The earlier, bare launch: kept only to show what the flags change.
export const BARE_FLAGS = ["--headless", "--no-first-run", "--no-default-browser-check"];

// Chrome's process kinds, from each process's own command line.
export function chromeKind(cmdline) {
  if (/--type=renderer/.test(cmdline)) return "renderer (runs the page)";
  if (/--type=gpu-process/.test(cmdline)) return "GPU";
  if (/network\.mojom\.NetworkService/.test(cmdline)) return "network";
  if (/storage\.mojom\.StorageService/.test(cmdline)) return "storage";
  if (/--type=utility/.test(cmdline)) return "other utility";
  if (/crashpad/.test(cmdline)) return "crash handler";
  if (/--type=/.test(cmdline)) return "other";
  return "browser (main)";
}

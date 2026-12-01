/* BudgIT service worker.
 * Makes the app installable. It does not cache your data: every request
 * goes to the server, and only when the server can't be reached does it
 * show a small "offline" page instead of the browser's error. */
const VERSION = "budgit-sw-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>BudgIT offline</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;
background:#0E1A13;color:#E6F0E8;text-align:center;padding:24px}h1{font-size:1.4rem}p{color:#9DB3A4}
button{margin-top:12px;min-height:44px;padding:0 18px;border:0;border-radius:10px;background:#3FB97A;color:#0E1A13;font-weight:600}</style>
</head><body><div><h1>BudgIT can't reach your PC</h1>
<p>Check that the PC is on and BudgIT is running, then try again.</p>
<button onclick="location.reload()">Try again</button></div></body></html>`;

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return; // let the browser handle everything else
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "X-SW": VERSION } }),
    ),
  );
});

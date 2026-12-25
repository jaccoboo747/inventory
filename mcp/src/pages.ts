// Server-rendered pages of the sign-in flow. Everything interpolated is escaped:
// client names and redirect hosts come from (possibly hostile) MCP clients.

export const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `
:root{color-scheme:light dark;--bg:#f6f7f5;--card:#fff;--fg:#1b1f1c;--muted:#5c665f;--accent:#16794c;--line:#dfe4e0;--warn:#a3460b}
@media (prefers-color-scheme:dark){:root{--bg:#121512;--card:#1b1f1c;--fg:#eef2ef;--muted:#a3ada6;--accent:#3fb37a;--line:#2c332e;--warn:#f0a36b}}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--fg);display:grid;place-items:center;min-height:100vh;padding:16px}
main{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:24px;max-width:440px;width:100%}
h1{font-size:1.3rem;margin:0 0 12px}p{margin:0 0 12px}.muted{color:var(--muted);font-size:.92rem}.warn{color:var(--warn)}
.logo{font-size:2rem}label{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid var(--line)}
input[type=checkbox]{width:20px;height:20px;margin-top:2px;accent-color:var(--accent)}
.row{display:flex;gap:10px;margin-top:16px}button,a.btn{flex:1;min-height:44px;border-radius:10px;border:1px solid var(--line);font:inherit;font-weight:600;cursor:pointer;background:transparent;color:var(--fg);text-align:center;text-decoration:none;display:grid;place-items:center}
button.primary,a.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}code{font-size:.9em}`;

export function page(title: string, body: string, status = 200, extraFormTargets: string[] = []): Response {
  const html = `<!doctype html><html lang="sk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`;
  const formAction = ["'self'", 'https://accounts.google.com', ...extraFormTargets].join(' ');
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`,
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    },
  });
}

export function messagePage(title: string, text: string, opts: { status?: number; backTo?: string } = {}): Response {
  const back = opts.backTo
    ? `<div class="row"><a class="btn primary" href="${escapeHtml(opts.backTo)}">Späť</a></div>`
    : '';
  return page(title, `<div class="logo">🥫</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>${back}`, opts.status ?? 400);
}

export function landingPage(appUrl: string, resource: string): Response {
  return page(
    'Špajzly pre Claude a ChatGPT',
    `<div class="logo">🥫</div><h1>Špajzly pre Claude a ChatGPT</h1>
<p>Toto je konektor, cez ktorý AI asistent vidí a upravuje tvoje zásoby v appke <a href="${escapeHtml(appUrl)}">Špajzly</a>.</p>
<p class="muted">Claude: Nastavenia → Konektory → Pridať vlastný konektor.<br>ChatGPT: Nastavenia → Aplikácie (Apps) → Pridať vlastný MCP server, overenie OAuth.<br>Vlož adresu:</p>
<p><code>${escapeHtml(resource)}</code></p>`,
  );
}

export interface ConsentView {
  clientName: string;
  clientDomain?: string;
  redirectHost: string;
  handle: string;
}

export function consentPage(v: ConsentView, formTargets: string[]): Response {
  const who = v.clientDomain
    ? `Aplikácia overená doménou <strong>${escapeHtml(v.clientDomain)}</strong>.`
    : 'Názov aplikácie si určila sama, nie je overený.';
  return page(
    'Pripojiť Špajzly',
    `<div class="logo">🥫</div>
<h1>Povoliť ${escapeHtml(v.clientName)} prístup k tvojim zásobám?</h1>
<p class="muted">${who} Prístup sa odošle na <strong>${escapeHtml(v.redirectHost)}</strong>.</p>
<form method="post" action="/authorize">
<input type="hidden" name="handle" value="${escapeHtml(v.handle)}">
<input type="hidden" name="scope" value="inventory.read">
<label><input type="checkbox" checked disabled> <span><strong>Čítanie</strong><br><span class="muted">Čo máš doma, kde to je a kedy to expiruje.</span></span></label>
<label><input type="checkbox" name="scope" value="inventory.write" checked> <span><strong>Zápis</strong><br><span class="muted">Pridávanie, spotrebovanie a vyhodenie zásob. Zmeny uvidíš v appke aj v histórii.</span></span></label>
<p class="muted">V ďalšom kroku sa prihlásiš Google účtom, ktorý používaš v appke Špajzly.</p>
<div class="row"><button name="decision" value="deny">Zamietnuť</button><button class="primary" name="decision" value="approve">Povoliť</button></div>
</form>`,
    200,
    formTargets,
  );
}

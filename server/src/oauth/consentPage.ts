import type { TokenScope } from '../lib/accessTokens'

/**
 * The consent page /authorize shows: who is asking, what they'll be able to
 * do, and a sign-in with the AdminLife email and password. Plain HTML, no
 * scripts, so it works anywhere and gives a strict CSP nothing to allow.
 */

const esc = (s: string) =>
    s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const STYLE = `
*{box-sizing:border-box}body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f6f5f2;color:#1d1d1b}
main{max-width:400px;margin:8vh auto;padding:28px;background:#fff;border:1px solid #e6e3dc;border-radius:14px}
h1{font-size:20px;margin:0 0 6px}p{margin:0 0 14px;color:#4b4a46}.muted{font-size:13px;color:#7a7872}
ul{margin:0 0 18px;padding-left:18px}label{display:block;font-size:13px;font-weight:600;margin:12px 0 4px}
input[type=email],input[type=password]{width:100%;padding:10px 12px;border:1px solid #d8d5cd;border-radius:8px;font:inherit}
.check{display:flex;gap:8px;align-items:flex-start;font-weight:400;font-size:14px;margin:6px 0 0}
.err{background:#fdecea;color:#8a1c12;padding:10px 12px;border-radius:8px;margin:0 0 14px;font-size:14px}
.row{display:flex;flex-direction:row-reverse;gap:10px;margin-top:20px}button{flex:1;padding:11px;border-radius:8px;font:inherit;font-weight:600;cursor:pointer;border:1px solid #1d1d1b}
.allow{background:#1d1d1b;color:#fff}.deny{background:#fff;color:#1d1d1b}`

function layout(title: string, body: string): string {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · AdminLife</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`
}

export function consentPage(v: {
    signedRequest: string
    clientName: string
    redirectUri: string
    scopes: TokenScope[]
    email?: string
    error?: string
}): string {
    const host = new URL(v.redirectUri).host
    const canWrite = v.scopes.includes('write')
    return layout(
        'Connect',
        `<h1>Connect ${esc(v.clientName)} to AdminLife</h1>
<p>It will act as you, on your real data:</p>
<ul><li>Read your AdminLife data</li>${canWrite ? '<li>Change it (every change is logged; nothing is hard-deleted)</li>' : ''}</ul>
${v.error ? `<div class="err">${esc(v.error)}</div>` : ''}
<form method="post" action="/authorize">
<input type="hidden" name="request" value="${esc(v.signedRequest)}">
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required value="${esc(v.email ?? '')}">
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
${canWrite ? '<label class="check"><input type="checkbox" name="allow_write" value="on" checked> Allow changes as well as reading</label>' : ''}
<!-- Allow comes first so Enter in the password field allows; row-reverse still shows Cancel on the left. -->
<div class="row"><button class="allow" type="submit" name="action" value="allow">Allow</button><button class="deny" type="submit" name="action" value="deny" formnovalidate>Cancel</button></div>
</form>
<p class="muted" style="margin-top:16px">You'll go back to ${esc(host)}. You can disconnect it any time from Profile → Access tokens.</p>`
    )
}

export function errorPage(message: string): string {
    return layout('Can’t connect', `<h1>Can’t connect</h1><p>${esc(message)}</p>`)
}

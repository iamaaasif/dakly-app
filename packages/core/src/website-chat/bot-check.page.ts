// Cloudflare only ever sees this page's host, so shops never have to be added to the Turnstile
// hostname list. The token goes to the widget by postMessage, addressed to the embedding origin.
export function botCheckPage({
  siteKey,
  parentOrigin,
  nonce,
}: {
  siteKey: string;
  parentOrigin: string;
  nonce: string;
}): string {
  const config = JSON.stringify({ siteKey, parentOrigin }).replaceAll('<', '\\u003c');
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Security check</title>
<style>html,body{margin:0;background:transparent;overflow:hidden}</style></head>
<body><div id="box"></div>
<script nonce="${nonce}">
var config = ${config};
function tell(type, token) {
  parent.postMessage({ source: 'dakly-bot-check', type: type, token: token }, config.parentOrigin);
}
function onTurnstileLoad() {
  turnstile.render('#box', {
    sitekey: config.siteKey,
    appearance: 'interaction-only',
    callback: function (token) { tell('token', token); },
    'error-callback': function () { tell('error'); },
    'before-interactive-callback': function () { tell('show'); },
    'after-interactive-callback': function () { tell('hide'); }
  });
}
</script>
<script nonce="${nonce}" src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad" async defer></script>
</body></html>`;
}

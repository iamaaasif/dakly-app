import { formatMoney } from '@dakly/contracts/money';

const STYLE = `:root{--action:rgb(194 79 4);--on-primary:white;--input-border:rgb(143 129 120)}
body{font-family:system-ui,sans-serif;max-width:28rem;margin:2rem auto;padding:0 1rem;line-height:1.5}
h1{font-size:1.625rem}dl,form{display:grid;gap:.75rem;margin:1.5rem 0}dd{margin:0;font-size:1.5rem;font-weight:600}
button{max-width:100%;padding:.75rem 1rem;border:1px solid var(--input-border);border-radius:.5rem;font:inherit;font-weight:600;background:var(--action);color:var(--on-primary)}
button:disabled{opacity:.6}`;

const texts = {
  paid: ['পেমেন্ট সম্পন্ন হয়েছে', 'দোকান আপনার পেমেন্ট পেয়েছে।'],
  refunded: ['টাকা ফেরত দেওয়া হয়েছে', 'বিস্তারিত জানার জন্য দোকানের সঙ্গে যোগাযোগ করুন।'],
  pending: ['পেমেন্ট যাচাই করা হচ্ছে', 'নিশ্চিত হতে একটু পরে এই পেজটি আবার দেখুন।'],
  closed: ['এই পেমেন্ট লিংক এখন ব্যবহার করা যাচ্ছে না', 'দোকানের সঙ্গে যোগাযোগ করুন।'],
} as const;

const SANDBOX_NOTICE = '<p>এটি পরীক্ষামূলক পেমেন্ট। দোকানে কোনো টাকা পাঠানো হবে না।</p>';

export function customerPaymentMessage(state: keyof typeof texts, isSandbox = false) {
  if (isSandbox && state === 'paid') return layout('পরীক্ষামূলক পেমেন্ট সম্পন্ন হয়েছে', SANDBOX_NOTICE);
  const [title, body] = texts[state];
  return layout(title, `<p>${body}</p>${isSandbox ? SANDBOX_NOTICE : ''}`);
}

export function customerNagadCheckoutPage(
  amountPoisha: number,
  siteKey: string | null,
  nonce: string,
  isSandbox = false,
) {
  const challenge = siteKey
    ? `<div class="cf-turnstile" data-sitekey="${escapeAttribute(siteKey)}" data-response-field-name="botCheckToken"></div>
<script nonce="${nonce}" async defer src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>`
    : '<input type="hidden" name="botCheckToken" value="fake-bot-check-pass">';
  return layout(
    'অর্ডারের পেমেন্ট',
    `${isSandbox ? SANDBOX_NOTICE : ''}<dl><dt>পরিশোধের পরিমাণ</dt><dd>${formatMoney(amountPoisha)}</dd></dl>
<form method="post" id="checkout">
${challenge}
<button type="submit">নগদে পেমেন্ট করুন</button>
<p id="message" role="alert"></p>
</form>
<script nonce="${nonce}">
const form = document.querySelector('#checkout');
const button = form.querySelector('button');
const message = document.querySelector('#message');
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const botCheckToken = new FormData(form).get('botCheckToken');
  if (!botCheckToken) {
    message.textContent = 'নিরাপত্তা যাচাই সম্পন্ন করুন।';
    return;
  }
  button.disabled = true;
  message.textContent = '';
  try {
    const response = await fetch(location.pathname, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ botCheckToken }),
    });
    if (!response.ok) throw new Error('Checkout could not open');
    const redirect = new URL((await response.json()).redirectUrl);
    if (redirect.protocol !== 'https:') throw new Error('Checkout could not open');
    location.assign(redirect.href);
  } catch {
    message.textContent = 'পেমেন্ট শুরু করা যায়নি। একটু পরে আবার চেষ্টা করুন।';
    window.turnstile?.reset();
    button.disabled = false;
  }
});
</script>`,
  );
}

function layout(title: string, body: string) {
  return `<!doctype html><html lang="bn"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title><style>${STYLE}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`;
}

function escapeAttribute(value: string) {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

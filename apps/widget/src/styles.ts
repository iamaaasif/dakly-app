// All widget styles live inside the shadow root, so the shop's page cannot restyle the chat and
// the chat cannot restyle the page. Colours come from three custom properties set from the shop's
// settings; the rest is fixed. Motion uses only transform and opacity.
export const styles = `
:host { all: initial; position: fixed; bottom: 16px; z-index: 2147483000; font-family: system-ui, -apple-system, 'Segoe UI', 'Noto Sans Bengali', 'Hind Siliguri', Roboto, sans-serif; --surface: #fff; --text: #0e0e0e; --text-muted: #525252; --page: #f0f0f0; --line: #dbdbdb; --field-line: #737373; --danger: var(--danger); --danger-soft: var(--danger-soft); --danger-line: var(--danger-line); --warning: var(--warning); --warning-soft: #fef9e7; --ease: cubic-bezier(.2,.8,.2,1); }
:host([data-position='right']) { right: 16px; }
:host([data-position='left']) { left: 16px; }
* { box-sizing: border-box; }
button { font: inherit; cursor: pointer; border: 0; -webkit-tap-highlight-color: transparent; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.launcher { position: relative; width: 60px; height: 60px; border-radius: 50%; background: var(--brand); color: var(--on-brand); display: grid; place-items: center; box-shadow: 0 1px 2px rgba(15,23,42,.2), 0 8px 24px rgba(15,23,42,.24); transition: transform .18s var(--ease), opacity .18s var(--ease); }
.launcher:hover { transform: scale(1.06); }
.launcher:active { transform: scale(.96); }
.launcher svg { width: 28px; height: 28px; }
.launcher.gone { opacity: 0; transform: scale(.8); pointer-events: none; visibility: hidden; transition: transform .18s var(--ease), opacity .18s var(--ease), visibility 0s .18s; }
.badge { position: absolute; top: -2px; right: -2px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 10px; background: var(--danger-line); color: var(--surface); font-size: 12px; font-weight: 700; line-height: 20px; text-align: center; border: 2px solid var(--surface); }
.badge[hidden] { display: none; }
:host([data-position='left']) .badge { right: auto; left: -2px; }
.nudge { position: absolute; bottom: 72px; width: max-content; max-width: min(260px, calc(100vw - 32px)); background: var(--surface); color: var(--text); border-radius: 16px; padding: 10px 28px 10px 14px; font-size: 15px; line-height: 1.55; box-shadow: 0 1px 2px rgba(15,23,42,.12), 0 8px 24px rgba(15,23,42,.18); text-align: left; transform-origin: bottom right; transition: transform .2s var(--ease), opacity .2s var(--ease); }
:host([data-position='right']) .nudge { right: 0; }
:host([data-position='left']) .nudge { left: 0; transform-origin: bottom left; }
.nudge.gone { opacity: 0; transform: translateY(8px) scale(.96); pointer-events: none; visibility: hidden; transition: transform .2s var(--ease), opacity .2s var(--ease), visibility 0s .2s; }
.nudge-text { background: transparent; color: inherit; text-align: left; padding: 0; min-height: 44px; display: flex; align-items: center; }
.nudge-close svg { width: 16px; height: 16px; }
.nudge-close { display: grid; place-items: center; position: absolute; top: 0; right: 0; width: 44px; height: 44px; background: transparent; color: var(--text-muted); font-size: 18px; border-radius: 50%; }

.panel { position: absolute; bottom: 72px; width: 380px; max-width: calc(100vw - 32px); height: min(600px, calc(100dvh - 104px)); background: var(--surface); color: var(--text); border-radius: 20px; box-shadow: 0 1px 2px rgba(15,23,42,.12), 0 16px 48px rgba(15,23,42,.28); display: flex; flex-direction: column; overflow: hidden; opacity: 0; transform: translateY(12px) scale(.98); transform-origin: bottom right; visibility: hidden; transition: transform .2s var(--ease), opacity .2s var(--ease), visibility 0s .2s; }
.panel.open { opacity: 1; transform: none; visibility: visible; transition: transform .2s var(--ease), opacity .2s var(--ease); }
:host([data-position='right']) .panel { right: 0; }
:host([data-position='left']) .panel { left: 0; transform-origin: bottom left; }

header { background: var(--brand); color: var(--on-brand); padding: 12px 8px 12px 16px; display: flex; align-items: center; gap: 12px; }
.avatar { flex: none; width: 40px; height: 40px; border-radius: 50%; background: rgba(255,255,255,.2); display: grid; place-items: center; }
.avatar svg { width: 22px; height: 22px; }
.heading { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.title { font-weight: 600; font-size: 16px; line-height: 1.4; overflow-wrap: anywhere; }
.status { font-size: 13px; line-height: 1.4; opacity: .9; display: flex; align-items: center; gap: 6px; }
.status.live::before { content: ''; flex: none; width: 8px; height: 8px; border-radius: 50%; background: #4ade80; }
header .buttons { display: flex; flex: none; }
header button { background: transparent; color: inherit; width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; }
header button:hover { background: rgba(255,255,255,.16); }
header button svg { width: 22px; height: 22px; }

.messages { flex: 1; overflow-y: auto; padding: 16px 12px 8px; display: flex; flex-direction: column; gap: 2px; background: var(--page); overscroll-behavior: contain; scroll-behavior: smooth; }
.bubble { max-width: 82%; padding: 9px 14px; border-radius: 18px; font-size: 15px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; box-shadow: 0 1px 1px rgba(15,23,42,.06); }
.bubble.shop { align-self: flex-start; background: var(--surface); border-bottom-left-radius: 6px; }
.bubble.visitor { align-self: flex-end; background: var(--brand); color: var(--on-brand); border-bottom-right-radius: 6px; }
.bubble.shop.joined { border-top-left-radius: 6px; }
.bubble.visitor.joined { border-top-right-radius: 6px; }
.bubble.sending { opacity: .65; }
.bubble.failed { background: var(--danger-soft); color: var(--danger); border: 1px solid var(--danger-line); text-align: left; }
.bubble a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.bubble.shop a { color: var(--brand-text); }
.bubble img { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; background: var(--line); border-radius: 12px; margin-bottom: 6px; }
.gap { height: 8px; flex: none; }
.meta { font-size: 12px; line-height: 1.4; color: var(--text-muted); margin: 2px 4px 0; }
.meta.visitor { align-self: flex-end; }
.meta.shop { align-self: flex-start; }
.meta.failed { color: var(--danger); font-weight: 600; }
.retry { align-self: flex-end; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 14px; border-radius: 22px; background: var(--surface); color: var(--danger); border: 1px solid var(--danger-line); font-weight: 600; font-size: 14px; }
.retry svg { width: 16px; height: 16px; }

.cards { align-self: flex-start; display: flex; gap: 10px; max-width: 100%; overflow-x: auto; scroll-snap-type: x proximity; padding: 2px 2px 6px; scrollbar-width: none; }
.card { flex: 0 0 224px; scroll-snap-align: start; background: var(--surface); border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 1px 2px rgba(15,23,42,.1); }
.card img { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; background: var(--line); }
.card-title { padding: 10px 14px 0; font-weight: 600; font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
.card-subtitle { padding: 2px 14px 10px; font-size: 14px; line-height: 1.5; color: var(--text-muted); overflow-wrap: anywhere; flex: 1; }
.card-button { display: block; text-align: center; text-decoration: none; background: var(--surface); color: var(--brand-text); border-top: 1px solid var(--line); padding: 0 14px; min-height: 44px; line-height: 44px; font-size: 15px; font-weight: 600; }
.card-button:hover { background: var(--page); }

.typing-row { align-self: flex-start; display: flex; gap: 4px; align-items: center; background: var(--surface); border-radius: 18px; border-bottom-left-radius: 6px; padding: 14px 16px; box-shadow: 0 1px 1px rgba(15,23,42,.06); margin-top: 6px; }
.typing-row i { width: 7px; height: 7px; border-radius: 50%; background: var(--field-line); }
.typing-row[hidden] { display: none; }

.phone, .callback { background: var(--surface); border-top: 1px solid var(--line); padding: 12px; font-size: 14px; line-height: 1.5; }
.phone[hidden], .callback[hidden], .phone form[hidden], .callback form[hidden] { display: none; }
.phone p, .callback p { margin: 0 0 8px; }
.phone form, .callback form { display: flex; gap: 8px; border: 0; padding: 0; }
.phone input, .callback input { flex: 1; min-width: 0; border: 1px solid var(--field-line); border-radius: 12px; padding: 10px 12px; min-height: 44px; font: inherit; font-size: 16px; }
.phone .save, .callback .save { background: var(--brand); color: var(--on-brand); border-radius: 12px; padding: 0 14px; min-height: 44px; font-weight: 600; }
.phone .skip, .callback .skip { background: transparent; color: var(--text-muted); padding: 0 8px; min-height: 44px; }
.callback form { flex-wrap: wrap; }
.callback input { flex: 1 1 100%; }
.callback .save { flex: 1; }
.note { align-self: center; font-size: 13px; line-height: 1.5; color: var(--text-muted); text-align: center; padding: 4px 8px; }

.banner { display: flex; align-items: center; gap: 8px; background: var(--surface)beb; color: var(--warning); font-size: 13px; line-height: 1.5; padding: 8px 16px; border-top: 1px solid var(--line); }
.banner::before { content: ''; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--warning); }
.banner[hidden] { display: none; }

form.composer { display: flex; align-items: flex-end; gap: 6px; padding: 10px 10px calc(10px + env(safe-area-inset-bottom)); border-top: 1px solid var(--line); background: var(--surface); }
textarea { flex: 1; min-width: 0; resize: none; border: 1px solid var(--field-line); border-radius: 22px; padding: 11px 16px; min-height: 44px; font: inherit; font-size: 16px; line-height: 1.5; max-height: 120px; color: var(--text); background: var(--surface); overflow-y: auto; }
textarea::placeholder { color: var(--text-muted); }
textarea:focus { border-color: var(--brand); }
textarea:focus-visible, button:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--brand-text); outline-offset: 2px; }
.attach { flex: none; background: transparent; color: var(--text-muted); width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; }
.attach:hover { background: var(--page); }
.attach svg { width: 22px; height: 22px; }
.send { flex: none; background: var(--brand); color: var(--on-brand); border-radius: 50%; width: 44px; height: 44px; display: grid; place-items: center; transition: transform .15s var(--ease), opacity .15s var(--ease); }
.send svg { width: 20px; height: 20px; }
.send:active:not(:disabled) { transform: scale(.94); }
.send:disabled { opacity: .4; cursor: default; }

@media (max-width: 600px) {
  :host { bottom: 12px; }
  :host([data-position='right']) { right: 12px; }
  :host([data-position='left']) { left: 12px; }
  .panel { position: fixed; inset: auto 0 0 0; width: 100vw; max-width: none; height: var(--viewport-height, 100dvh); border-radius: 0; transform: translateY(24px); }
  .panel.open { transform: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .typing-row i { animation: bounce 1.2s infinite ease-in-out; }
  .typing-row i:nth-child(2) { animation-delay: .15s; }
  .typing-row i:nth-child(3) { animation-delay: .3s; }
}
@media (prefers-reduced-motion: reduce) {
  .panel, .launcher, .nudge, .send { transition: none !important; }
  .messages { scroll-behavior: auto; }
}
@keyframes bounce { 0%, 60%, 100% { transform: translateY(0); opacity: .5; } 30% { transform: translateY(-4px); opacity: 1; } }
`;

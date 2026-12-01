// All widget styles live inside the shadow root, so the shop's page cannot restyle the chat and
// the chat cannot restyle the page. Colours come from two custom properties set from the shop's
// settings; the rest is fixed.
export const styles = `
:host { all: initial; position: fixed; bottom: 16px; z-index: 2147483000; font-family: system-ui, -apple-system, 'Segoe UI', 'Noto Sans Bengali', Roboto, sans-serif; }
:host([data-position='right']) { right: 16px; }
:host([data-position='left']) { left: 16px; }
* { box-sizing: border-box; }
button { font: inherit; cursor: pointer; border: 0; }
.launcher { width: 56px; height: 56px; border-radius: 50%; background: var(--brand); color: var(--on-brand); display: grid; place-items: center; box-shadow: 0 4px 16px rgba(0,0,0,.25); }
.launcher svg { width: 26px; height: 26px; }
.panel { position: absolute; bottom: 68px; width: 372px; max-width: calc(100vw - 32px); height: min(560px, calc(100dvh - 100px)); background: #fff; color: #111827; border-radius: 16px; box-shadow: 0 8px 32px rgba(0,0,0,.28); display: flex; flex-direction: column; overflow: hidden; }
:host([data-position='right']) .panel { right: 0; }
:host([data-position='left']) .panel { left: 0; }
.panel[hidden], .launcher[hidden] { display: none; }
header { background: var(--brand); color: var(--on-brand); padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; font-weight: 600; font-size: 16px; }
header > div { display: flex; }
header button { background: transparent; color: inherit; width: 36px; height: 36px; border-radius: 50%; font-size: 22px; line-height: 1; }
.messages { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 8px; background: #f3f4f6; overscroll-behavior: contain; }
.bubble { max-width: 82%; padding: 8px 12px; border-radius: 14px; font-size: 15px; line-height: 1.4; white-space: pre-wrap; overflow-wrap: anywhere; }
.bubble.shop { align-self: flex-start; background: #fff; border-bottom-left-radius: 4px; }
.bubble.visitor { align-self: flex-end; background: var(--brand); color: var(--on-brand); border-bottom-right-radius: 4px; }
.bubble.sending { opacity: .6; }
.bubble.failed { background: #fee2e2; color: #991b1b; text-align: left; border: 1px solid #fca5a5; }
.bubble img { display: block; max-width: 100%; max-height: 220px; border-radius: 10px; margin-bottom: 4px; }
.cards { align-self: flex-start; display: flex; gap: 8px; max-width: 100%; overflow-x: auto; scroll-snap-type: x proximity; padding-bottom: 2px; }
.card { flex: 0 0 220px; scroll-snap-align: start; background: #fff; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; border: 1px solid #e5e7eb; }
.card img { display: block; width: 100%; height: 140px; object-fit: cover; }
.card-title { padding: 8px 12px 0; font-weight: 600; font-size: 15px; overflow-wrap: anywhere; }
.card-subtitle { padding: 2px 12px 8px; font-size: 14px; color: #4b5563; overflow-wrap: anywhere; }
.card-button { display: block; text-align: center; text-decoration: none; background: #fff; color: var(--brand); border-top: 1px solid #e5e7eb; padding: 0 12px; min-height: 44px; line-height: 44px; font-size: 15px; font-weight: 600; }
.attach { background: transparent; color: #4b5563; width: 44px; min-height: 44px; border-radius: 12px; display: grid; place-items: center; }
.attach svg { width: 22px; height: 22px; }
.phone, .callback { background: #fff; border-top: 1px solid #e5e7eb; padding: 10px 12px; font-size: 14px; }
.phone[hidden], .callback[hidden], .phone form[hidden], .callback form[hidden] { display: none; }
.phone p, .callback p { margin: 0 0 8px; }
.phone form, .callback form { display: flex; gap: 8px; border: 0; padding: 0; }
.phone input, .callback input { flex: 1; min-width: 0; border: 1px solid #d1d5db; border-radius: 10px; padding: 8px 10px; font: inherit; font-size: 16px; }
.phone .save, .callback .save { background: var(--brand); color: var(--on-brand); border-radius: 10px; padding: 0 12px; min-height: 40px; font-weight: 600; }
.phone .skip, .callback .skip { background: transparent; color: #4b5563; padding: 0 8px; min-height: 40px; }
.callback form { flex-wrap: wrap; }
.callback input { flex: 1 1 100%; }
.callback .save { flex: 1; }
.note.hours { align-self: flex-start; }
.note { align-self: flex-end; font-size: 12px; color: #4b5563; }
.typing { font-size: 13px; color: #4b5563; padding: 0 16px 6px; min-height: 20px; background: #f3f4f6; }
.banner { background: #fef3c7; color: #92400e; font-size: 13px; padding: 6px 16px; }
form { display: flex; gap: 8px; padding: 10px; border-top: 1px solid #e5e7eb; background: #fff; }
textarea { flex: 1; resize: none; border: 1px solid #d1d5db; border-radius: 12px; padding: 9px 12px; font: inherit; font-size: 16px; max-height: 96px; color: #111827; background: #fff; }
textarea:focus-visible, button:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.send { background: var(--brand); color: var(--on-brand); border-radius: 12px; padding: 0 16px; font-weight: 600; min-height: 44px; }
.send:disabled { opacity: .5; cursor: default; }
@media (max-width: 600px) {
  :host { bottom: 12px; }
  :host([data-position='right']) { right: 12px; }
  :host([data-position='left']) { left: 12px; }
  .panel { position: fixed; inset: 0; width: 100vw; max-width: none; height: 100dvh; border-radius: 0; }
}
@media (prefers-reduced-motion: no-preference) { .panel { animation: rise .18s ease-out; } }
@keyframes rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
`;

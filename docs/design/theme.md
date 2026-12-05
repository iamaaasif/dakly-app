# Theme

Components use the shared CSS variables from `packages/ui/src/theme.css`. Tailwind exposes the same variables to the web and admin apps. [Dakly Brand & Colors palette](https://www.figma.com/design/RGeyTfk0FwDaOH0WSYdk7P/Dakly?node-id=223-3533)

## Colour

| Token                       | Light     | Use                                                                                    |
| --------------------------- | --------- | -------------------------------------------------------------------------------------- |
| `--color-background`        | `#F0F0F0` | Page background                                                                        |
| `--color-variation-surface` | `#F7F7F7` | Variant table header and selected-row actions                                          |
| `--color-variation-control` | `#F0F0F0` | Variation chips and option action buttons                                              |
| `--color-variation-border`  | `#DBDBDB` | Variation cards, grid and amount field borders                                         |
| `--color-surface`           | `#FFFFFF` | Cards, panels, inputs                                                                  |
| `--color-surface-muted`     | `#F7F7F7` | Table headers, selected rows, quiet fills                                              |
| `--color-neutral-soft`      | `#F0F0F0` | Neutral badges (Waiting for them)                                                      |
| `--color-border`            | `#DBDBDB` | Decorative card borders                                                                |
| `--color-border-strong`     | `#BFBFBF` | Decorative dividers only                                                               |
| `--color-text`              | `#0E0E0E` | Body text, headings                                                                    |
| `--color-text-secondary`    | `#3D3D3D` | Inbox folder names and other quiet labels                                              |
| `--color-text-muted`        | `#525252` | Secondary text, labels, captions                                                       |
| `--color-text-subtle`       | `#737373` | Disabled or decorative text only                                                       |
| `--color-primary`           | `#0049F7` | Brand color and primary buttons                                                        |
| `--color-primary-hover`     | `#003ED6` | Primary button hover                                                                   |
| `--color-primary-soft`      | `#EFF4FF` | Active nav background, highlighted cards                                               |
| `--color-action`            | `#0049F7` | Interactive fills and link text on white or page background                            |
| `--color-action-hover`      | `#003ED6` | Primary button hover                                                                   |
| `--color-action-pressed`    | `#0033B3` | Pressed primary controls                                                               |
| `--color-focus`             | `#0049F7` | Focus outline on white or page background                                              |
| `--color-input-border`      | `#737373` | Input and secondary button boundaries                                                  |
| `--color-danger-hover`      | `#7F1D1D` | Destructive button hover                                                               |
| `--color-on-primary`        | `#FFFFFF` | Text on primary                                                                        |
| `--color-inverse`           | `#0E0E0E` | Dark buttons (Ask Dakly AI, AI agent), toasts                                          |
| `--color-success`           | `#065F46` | Positive change, "AI is handling", delivered                                           |
| `--color-success-soft`      | `#ECFDF3` | Success badges and banners                                                             |
| `--color-warning`           | `#92400E` | Needs attention, running low                                                           |
| `--color-warning-soft`      | `#FEF9E7` | Warning badges                                                                         |
| `--color-danger`            | `#991B1B` | Errors, destructive actions, failed                                                    |
| `--color-danger-soft`       | `#FEF2F2` | Error banners                                                                          |
| `--color-info`              | `#075985` | Neutral information, links in tables                                                   |
| `--color-info-soft`         | `#F0F9FF` | Info badges                                                                            |
| `--color-facebook`          | `#1665D8` | The Continue with Facebook button (white text, 5.4:1)                                  |
| `--color-facebook-hover`    | `#1255B3` | Hover fill of the Facebook button                                                      |
| `--color-instagram`         | `#B82D7C` | Instagram channel icon (white icon, 5.7:1; the single pink stands in for the gradient) |
| `--color-whatsapp`          | `#25D366` | WhatsApp channel logo only                                                             |
| `--color-ai`                | `#477AFF` | Decorative AI accents and gradient starts                                              |
| `--color-ai-text`           | `#00288F` | AI badges and labels on light surfaces                                                 |
| `--color-ai-soft`           | `#EFF4FF` | AI badge background                                                                    |

Channel colours (Messenger blue, WhatsApp green, Instagram gradient) appear only in channel icons, never as UI colours.

The favicon is `icon.svg` in the web and admin app folders: the blue Dakly mark with the white bubble and eyes. The website chat widget defaults to Blue 500 and its fixed greys follow the neutral ramp; the widget keeps its colours inside its shadow root because it cannot read this file. The checked contrast of every pair in use is in [contrast.md](contrast.md).

Dark mode is not in release 1. Keep every colour behind a token so it can be added without touching components.

Normal text needs at least 4.5:1 contrast. The 3:1 large-text exception starts at 18 pt (24 CSS px), or 14 pt (about 18.67 CSS px) bold; 14 px semibold does not qualify. See [W3C contrast minimum](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum).

Blue 500 is the main brand and action fill. Blue 50 is the muted brand background, Blue 600 is the primary hover fill, Blue 700 is the pressed fill, Blue 800 is strong accent text, and Blue 950 is the deep brand background. The shared theme includes all eleven blue shades for use in data and branding.

The shared neutral ramp runs from Neutral 50 to Neutral 950. Variation controls and borders use Neutral 100 and 200. The six opacity tokens use Primary 500 and Neutral 950 at 4%, 8%, and 16%. Card shadows use Neutral 950 at 8%, and overlay shadows use it at 16%.

The status text and background pairs come from the alert samples in the brand guide. Success uses `#065F46` on `#ECFDF3`, warning uses `#92400E` on `#FEF9E7`, danger uses `#991B1B` on `#FEF2F2`, and info uses `#075985` on `#F0F9FF`. These pairs are pending additions to the Figma Color collection. Destructive hover uses the existing `#7F1D1D` UI shade pending a design token. The Color collection defines the four decorative status accents. Focus rings are 2 px with a 2 px offset. Dark surfaces use Blue 300 for the focus ring.

## Type

Font: Inter, with `"Noto Sans Bengali"` next in the stack so Bangla AI output and customer names render well. Load both with `next/font`. Bangla-tagged content, including inherited language, uses 1.5 line height for heading defaults. Explicit leading must keep at least that minimum; larger unitless or fixed leading is preserved. Nested English content uses the original sizes and line heights below.

| Token       | Size / line height | Weight | Use                                |
| ----------- | ------------------ | ------ | ---------------------------------- |
| `text-xs`   | 12 / 18            | 500    | Badges, table captions, timestamps |
| `text-sm`   | 13 / 20            | 400    | Secondary text, table cells        |
| `text-base` | 14 / 22            | 400    | Body, inputs, buttons              |
| `text-md`   | 16 / 24            | 600    | Card titles, dialog titles         |
| `text-lg`   | 20 / 28            | 600    | Section headings                   |
| `text-xl`   | 28 / 34            | 700    | Page titles                        |
| `text-2xl`  | 36 / 42            | 700    | Dashboard numbers, greeting        |

Weights: 400, 500, 600, 700 only. Numbers in tables and KPI cards use `tabular-nums`.

## Space, radius, shadow

- Space: Tailwind's 4 px scale. Use 1, 2, 3, 4, 6, 8, 12 (4 px to 48 px). Page padding is 6 on phone and 8 on desktop.
- Radius: `--radius-sm` 6 px (badges, inputs inside tables), `--radius-md` 8 px (buttons, inputs), `--radius-lg` 12 px (cards, panels), `--radius-full` for pills and avatars.
- Shadow: cards use a border, not a shadow. `--shadow-overlay` only for menus, popovers, dialogs and toasts.

## Layout

- Sidebar 248 px on desktop, icons only at 64 px when collapsed, a sheet on phone. The top bar is 56 px.
- Content max width 1280 px; forms max 640 px.
- Breakpoints: Tailwind defaults. Design phone first (360 px), then `md` (768) and `lg` (1024).

## Icons

`lucide-react`, 16 px in controls, tables, and navigation, stroke width 1.75. No emoji in the UI.

# Contrast check

Contrast of every text and surface pair in use, measured with the WCAG 2.1 formula. Text needs 4.5:1; icons and control borders need 3:1. Produced for POL-25 when the final blue brand colours landed.

| Pair                                | Foreground | Background | Ratio   | Needs | Result | Note                        |
| ----------------------------------- | ---------- | ---------- | ------- | ----- | ------ | --------------------------- |
| Body text                           | `#0E0E0E`  | `#FFFFFF`  | 19.30:1 | 4.5:1 | Pass   |                             |
| Body text on page                   | `#0E0E0E`  | `#F0F0F0`  | 16.94:1 | 4.5:1 | Pass   |                             |
| Secondary text                      | `#3D3D3D`  | `#FFFFFF`  | 10.86:1 | 4.5:1 | Pass   |                             |
| Muted text                          | `#525252`  | `#FFFFFF`  | 7.81:1  | 4.5:1 | Pass   |                             |
| Muted text on page                  | `#525252`  | `#F0F0F0`  | 6.86:1  | 4.5:1 | Pass   |                             |
| Subtle text                         | `#737373`  | `#FFFFFF`  | 4.74:1  | 4.5:1 | Pass   | Disabled or decorative only |
| Input border                        | `#737373`  | `#FFFFFF`  | 4.74:1  | 3:1   | Pass   |                             |
| Action text and links               | `#0049F7`  | `#FFFFFF`  | 6.37:1  | 4.5:1 | Pass   |                             |
| Action text on page                 | `#0049F7`  | `#F0F0F0`  | 5.59:1  | 4.5:1 | Pass   |                             |
| Action hover (600) text             | `#003ED6`  | `#FFFFFF`  | 7.89:1  | 4.5:1 | Pass   |                             |
| White on primary button (500)       | `#FFFFFF`  | `#0049F7`  | 6.37:1  | 4.5:1 | Pass   |                             |
| White on hover (600)                | `#FFFFFF`  | `#003ED6`  | 7.89:1  | 4.5:1 | Pass   |                             |
| White on pressed (700)              | `#FFFFFF`  | `#0033B3`  | 9.88:1  | 4.5:1 | Pass   |                             |
| Primary on soft (50)                | `#0049F7`  | `#EFF4FF`  | 5.78:1  | 4.5:1 | Pass   |                             |
| Active nav text on 100              | `#0049F7`  | `#DBE7FF`  | 5.12:1  | 4.5:1 | Pass   |                             |
| Focus ring on light                 | `#0049F7`  | `#FFFFFF`  | 6.37:1  | 3:1   | Pass   |                             |
| Focus ring on dark (300 on 950)     | `#85ACFF`  | `#001440`  | 7.96:1  | 3:1   | Pass   |                             |
| AI text on AI soft (800 on 50)      | `#00288F`  | `#EFF4FF`  | 11.21:1 | 4.5:1 | Pass   |                             |
| AI icon (400 on 50)                 | `#477AFF`  | `#EFF4FF`  | 3.47:1  | 3:1   | Pass   | Icons only                  |
| AI icon on white                    | `#477AFF`  | `#FFFFFF`  | 3.82:1  | 3:1   | Pass   | Icons only                  |
| AI accent on deep blue (400 on 950) | `#477AFF`  | `#001440`  | 4.68:1  | 3:1   | Pass   | Gradient start, icons       |
| White on dark blue 900              | `#FFFFFF`  | `#001F6B`  | 14.91:1 | 4.5:1 | Pass   |                             |
| White on blue 950                   | `#FFFFFF`  | `#001440`  | 17.89:1 | 4.5:1 | Pass   |                             |
| White on inverse button             | `#FFFFFF`  | `#0E0E0E`  | 19.30:1 | 4.5:1 | Pass   |                             |
| Success on soft                     | `#065F46`  | `#ECFDF3`  | 7.29:1  | 4.5:1 | Pass   | Badges                      |
| Warning on soft                     | `#92400E`  | `#FEF9E7`  | 6.72:1  | 4.5:1 | Pass   | Badges                      |
| Danger on soft                      | `#991B1B`  | `#FEF2F2`  | 7.60:1  | 4.5:1 | Pass   | Badges                      |
| Info on soft                        | `#075985`  | `#F0F9FF`  | 7.09:1  | 4.5:1 | Pass   | Badges                      |
| White on danger hover               | `#FFFFFF`  | `#7F1D1D`  | 10.02:1 | 4.5:1 | Pass   |                             |
| Success accent                      | `#16A34A`  | `#FFFFFF`  | 3.30:1  | 3:1   | Pass   | Chart and icon only         |
| Warning accent                      | `#D97706`  | `#FFFFFF`  | 3.19:1  | 3:1   | Pass   | Chart and icon only         |
| Danger accent                       | `#DC2626`  | `#FFFFFF`  | 4.83:1  | 3:1   | Pass   | Chart and icon only         |
| Info accent                         | `#0284C7`  | `#FFFFFF`  | 4.10:1  | 3:1   | Pass   | Chart and icon only         |
| White on Facebook button            | `#FFFFFF`  | `#1665D8`  | 5.40:1  | 4.5:1 | Pass   |                             |
| White on Instagram icon             | `#FFFFFF`  | `#B82D7C`  | 5.67:1  | 3:1   | Pass   |                             |
| Widget: white on default colour     | `#FFFFFF`  | `#0049F7`  | 6.37:1  | 4.5:1 | Pass   |                             |
| Widget: text on page                | `#0E0E0E`  | `#F0F0F0`  | 16.94:1 | 4.5:1 | Pass   |                             |
| Widget: muted on page               | `#525252`  | `#F0F0F0`  | 6.86:1  | 4.5:1 | Pass   |                             |
| Widget: input border                | `#737373`  | `#FFFFFF`  | 4.74:1  | 3:1   | Pass   |                             |
| Widget: failed message              | `#991B1B`  | `#FEF2F2`  | 7.60:1  | 4.5:1 | Pass   |                             |
| Widget: banner                      | `#92400E`  | `#FEF9E7`  | 6.72:1  | 4.5:1 | Pass   |                             |

## Not used as text

These fail as text on white and stay out of text: Blue 400 `#477AFF` (3.82:1), Neutral 400 `#999999` (2.85:1) and Blue 300 `#85ACFF` with white (2.25:1, disabled controls are exempt). `--color-border-strong` `#BFBFBF` (1.84:1) draws decorative dividers only; input boundaries use `--color-input-border`. Blue 400 appears only as icon colour (`text-ai` on Sparkles and tile icons) and gradient start.

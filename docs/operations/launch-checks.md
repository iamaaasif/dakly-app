# Launch checks

Use a disposable local database and queue with fake integrations for launch checks. The launch smoke is a small, repeatable pass. The larger shop and socket capacity checks remain in the [scale rules](../rules/scale.md).

| Check                          | Release 1 acceptance                                                                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inbox intake and fake AI reply | Replay 20 sample conversations. Every inbound message appears once and every eligible reply is sent once. Record inbox p95 under 2 seconds and reply p95 under 8 seconds. |
| Browser                        | Run the browser suite with its isolated fixture. Record the commit, browser and any failed scenario.                                                                      |
| Accessibility                  | Run the sign-in, disconnected inbox, connected empty inbox and AI Agent settings scans at 360 and 1440 px. Record every WCAG A or AA finding and the screen it affects.   |

Run `pnpm test:e2e accessibility.spec.ts` through the local browser harness. It uses [Playwright with axe](https://playwright.dev/docs/accessibility-testing).

Local axe passed sign-in, the disconnected and connected empty inbox, and AI Agent settings at 360 and 1440 px. The Account menu includes the visible Bangla initials in its accessible name and opens with Enter at both widths. The connected inbox uses a disposable Messenger connection fixture. Verify provider delivery and concurrent load in staging.

## Provider sandboxes

Use approved test accounts and synthetic fixture records. Record the job or intent ID, provider response category and observed store outcome. Keep keys and personal details out of the release record.

- Nagad. Follow the [Nagad sandbox checklist](nagad-sandbox-checklist.md). Verify the payment once and confirm a replay leaves the invoice or credit outcome unchanged.
- Meta. Send a test message through each enabled Messenger, Instagram and WhatsApp channel. Verify the inbox receives it once, the reply uses the right channel, and reconnect or opt-out is visible. Check WhatsApp utility template approval before attempting an out-of-window test.
- Email and sign-in. Use the staging mail route to verify email codes and renewal notices. Confirm an invalid or expired code has no session effect.
- File storage. Upload and read a small test attachment with its own shop. Verify it is unavailable to a second shop and that the erasure job removes the staged test object.

Staging accounts and approved templates are required for provider results. Local fake-driver results belong in a separate entry.

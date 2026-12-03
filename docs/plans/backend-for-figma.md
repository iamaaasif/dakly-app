# Backend plan for the Dakly designs

This plan covers the gaps from the Figma review. Keep each review on a feature branch from current main. Every shop-scoped change uses the active store from the verified session, the existing permission model, and a cross-store test. Include the task ID, feature documentation, test results and deployment dependencies in each PR.

## Review order

| Order | Scope                                 | Delivery and acceptance                                                                                                                                                                                                                                                                                                                         |
| ----- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | HOME-8 mark all notifications as read | Bring the existing branch up to date with main. Verify the operation updates unread cards for the signed-in member and active store only, and that repeated calls succeed. Ship before the frontend starts calling the endpoint.                                                                                                                |
| 2     | ACC-20 store website                  | Add a nullable website field to the existing `PATCH /store` request. Reuse the onboarding URL validation and scheme normalization. Omission preserves the value. Null clears it. Review the change with persistence, permission and store-isolation tests.                                                                                      |
| 3     | Team directory                        | Add member search and filters to `GET /members` before pagination. Use a stable cursor and test combined filters and cross-store isolation. Add role counts in a separate review if the design requires them. Agree whether pending invitations count.                                                                                          |
| 4     | Account and store details             | Add store creation date, member role and permitted store details to the account store list. Gate billing and settings fields by the membership on each listed store. A separate account profile slice adds name editing. Avatar upload requires private storage, file validation and ownership.                                                 |
| 5     | Dashboard and conversation reports    | Start with the oldest waiting conversation and daily authored reply totals. Define waiting, sent replies, the AI share denominator and the shop day before comparing periods. Add historical response times, channel breakdowns, team activity and CSV in later slices. Compare report totals and CSV on the same fixture across shop midnight. |
| 6     | Notification preferences              | Ship per-event channels, quiet hours and digest scheduling in reviewable slices. Define which alerts may bypass quiet hours and how existing preferences map to the new options. Verify the worker uses the stored preferences and retries without duplicate delivery. Test delivery needs a verified destination and rate limiting.            |
| 7     | Notification card context             | Add typed counts and estimates only when event producers can supply them. Define estimates and retention. Verify older cards decode and that the member cannot see people or data outside their store permissions.                                                                                                                              |

## Decisions before broader work

- Additional owned stores need a decision on limits, plans and duplicate creation. Keep first-store onboarding idempotent.
- Conversation revenue and order counts need an attribution rule. Topic reporting needs a taxonomy and retention policy. Staff-level reporting needs a visibility rule.
- Team notification defaults and new second factors need a product and security decision. The current release uses an authenticator app.
- Billing payment method and invoice changes belong to PAY-9 and must follow the existing release payment-provider decision.
- Product column settings need a decision about whether preferences belong to each member or each shop. The unsaved editor prompt belongs to the frontend.
- Video lessons need published recordings and captions. The written guide does not require an API.

## ACC-20 implementation

- [x] Write API tests in `packages/core/src/stores/stores.int.spec.ts` for normalizing and clearing a website, preserving it when omitted, rejecting unsafe values, and enforcing store permissions and isolation.
- [x] Run the new tests against the original contract and confirm the website update fails.
- [x] Update `packages/contracts/src/stores.ts` using `websiteUrlSchema.nullable().optional()`. The repository already writes the parsed fields to the current store. The column and response already exist.
- [x] Run the store integration tests and update the account and team feature doc and the ACC-20 tracker row.
- [x] Run repository checks and open [ACC-20 for review](https://github.com/iamaaasif/dakly-app/pull/956).

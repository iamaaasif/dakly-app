# Module boundaries

Each folder in `packages/core/src/` (except `platform/`) is a feature and a NestJS module. A feature may use another feature only through its `*.module.ts`, `*.service.ts` or `*.events.ts` file.

**Why:** if `orders` reads the `contacts` table directly, a change to contacts silently breaks orders. Going through the service keeps one owner per table.

Wrong:

```ts
// packages/core/src/orders/orders.service.ts
import { ContactsRepository } from '../contacts/contacts.repository';
```

Right:

```ts
import { ContactsService } from '../contacts/contacts.service';
```

Other rules, all checked by `pnpm lint:boundaries` (`.dependency-cruiser.cjs`):

- `platform/` never imports a feature.
- Only `*.repository.ts` files and `platform/database/` import `@dakly/db` or `drizzle-orm`; `apps/api` and `apps/worker` never do.
- Controllers, guards, pipes, decorators and other files with a role suffix never import a repository. Services, their use-case files, jobs, other repositories and `*.module.ts` wiring may ([layers.md](layers.md)).
- `packages/contracts` imports nothing but zod, because the browser uses it.
- `packages/providers` never imports `packages/core`, `packages/db` or an app.
- A web feature (`apps/web/src/features/x`) never imports another web feature.
- `apps/web` and `apps/admin` never import `packages/core` or `packages/db`.
- No circular imports. Cycles through the web apps' `@/` alias are not seen, because dependency-cruiser does not resolve it.

When feature A must react to something in feature B (order paid → send WhatsApp receipt), B emits an event and A listens. B does not call A.

## Read-only reads across features

A few queries must join another feature's table to stay one indexed query. They read only, the owner keeps every write, and each one is listed here.

| Reader             | Tables                                                                                                                                                                                                      | Why                                                                                                                                                                                                   | Who owns writes                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `contacts`         | `contact_consent_current`                                                                                                                                                                                   | Compiling segment conditions on consent into the contacts count                                                                                                                                       | `consents`                                                                                   |
| `sending`          | `campaign_recipients`, `campaigns`, `automation_run_steps` (its `channel`, `category`, `outcome` and `sent_at`)                                                                                             | The frequency cap counts campaign and workflow sends together (A1, A2)                                                                                                                                | `campaigns`, `automations`                                                                   |
| `contact-memory`   | `conversations` (customer messages and the memory checkpoint columns it owns), `messages`, `orders`, `order_items`                                                                                          | One short read of the evidence for a memory update, and one guarded save with the checkpoint                                                                                                          | `messaging`, `orders`                                                                        |
| `messaging`        | `contacts` (its `deleted_at`)                                                                                                                                                                               | The inbox list hides deleted contacts' conversations in one indexed page                                                                                                                              | `contacts`                                                                                   |
| `messaging`        | `products`, `product_variants`, `orders`, `ai_agent_settings`, `channel_connections`                                                                                                                        | The later-lead send can still be stopped or invalidated while it waits in the outgoing queue. One store-scoped read checks the recorded price, stock, orders and settings before the send is claimed. | `products`, `orders`, `ai-agent`, `channels`                                                 |
| `price-offers`     | `conversations`, `messages`                                                                                                                                                                                 | Verify the customer turn and that the AI sent the offer                                                                                                                                               | `messaging`                                                                                  |
| `team`             | `users` (account enabled state)                                                                                                                                                                             | Choose a shop owner who can read a staff notice                                                                                                                                                       | `auth`                                                                                       |
| `customer-profile` | `contacts`, `contact_stats`, `orders`, `order_items`, `product_variants`, `products`, `files` (photo key), `campaign_recipients`, `campaigns`, `automation_runs`, `automations`, `consents`, `users` (name) | One customer's profile pages: each page is one indexed query by contact                                                                                                                               | `contacts`, `orders`, `products`, `platform`, `campaigns`, `automations`, `consents`, `auth` |

# Realtime recovery and fake AI latency

Run these tests with a disposable local database, queue and fake integrations. The app uses WebSockets for live staff updates and long polling on networks that refuse WebSockets.

| Scenario                                 | Observed      | Measurement                                                                                                 |
| ---------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------- |
| Inbox after a three-second WebSocket cut | 4,102 ms      | From allowing WebSocket attempts again until the reply appeared. This test also permits long-poll fallback. |
| Notification catch-up                    | 393 ms        | From restoring WebSocket access until the three missed events reached the client in order, once each.       |
| Chat classification, fast tier           | 5 ms          | Persisted model-call latency for the scripted classification.                                               |
| Chat reply, reply tier                   | 0 ms and 0 ms | Two scripted model calls, measured on a millisecond clock.                                                  |
| Fake end-to-end reply service            | 1,441 ms      | From reply service invocation through storage of the tool-grounded reply.                                   |

These are single observations on the local test host with Chromium and the fake driver. They include browser polling or service work where stated. They establish neither a percentile nor live-provider latency. The AI sample starts after intake and ends before delivery.

Run `pnpm test:e2e realtime.spec.ts` and read the `chat-recovery-ms` and `notification-recovery-ms` attachments. Six browser scenarios passed, including fallback to long polling and recovery from an offline browser. For AI timings, run `pnpm --filter @dakly/core test:int src/ai-agent/ai-agent.int.spec.ts -t 'answers price and delivery' --reporter=verbose` and read the `fake-ai-latency` annotation.

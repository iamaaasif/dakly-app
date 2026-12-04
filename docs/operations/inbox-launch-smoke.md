# Inbox launch smoke

Run against a disposable PostgreSQL database and Redis with the test schema applied. The fake model follows a scripted product lookup. The Meta stub records dispatch without a network request.

```sh
env -u OPENAI_API_KEY -u KNOWLEDGE_EVAL_LIVE LLM_DRIVER=fake \
  pnpm --filter @dakly/core test:int src/ai-agent/ai-agent.int.spec.ts \
  -t 'fake-driver launch smoke' --reporter=verbose
```

The smoke sends 20 messages from distinct synthetic customers to one shop. The default is serial. To measure concurrent service handling on staging infrastructure, use the release checkout and disposable PostgreSQL and Redis services that are separate from the running staging app:

```sh
env -u OPENAI_API_KEY -u KNOWLEDGE_EVAL_LIVE LLM_DRIVER=fake \
  DAKLY_INBOX_SMOKE_CONCURRENCY=2 \
  pnpm --filter @dakly/core test:int src/ai-agent/ai-agent.int.spec.ts \
  -t 'fake-driver launch smoke' --reporter=verbose
```

Use 1, 2 or 3 conversations in flight. The harness refuses a larger batch before creating its fixture shop, since a shop can have at most three simultaneous model calls. Run the same command with 1 for a serial comparison. Each message appears in the inbox, receives a reply priced from the catalogue and produces one outbound dispatch. Replaying the intake, reply and dispatch must leave a single inbound message and a single sent reply per conversation.

The local run recorded a p95 of 141 ms for inbox intake and 1,131 ms through fake reply dispatch across 20 conversations. That result is the serial baseline. The `launch-inbox` annotation records concurrency, inbox p95 and reply p50 and p95. The inbox measurement ends when the intake can be read through the inbox service. The reply measurement starts at intake and ends at the first successful fake dispatch. Both timings cover direct service calls on the test machine.

The [scale budgets](../rules/scale.md#performance-budgets) set targets of under 2 seconds p95 until a new message is visible in the browser and under 8 seconds p95 and 4 seconds p50 until a reply is sent. Measure browser visibility, queue wait and provider delivery separately against the running staging app. Keep those results separate from the concurrent fake-driver timings. The local smoke checks integrity and records timings without a wall-clock assertion.

Run monitored live AI evals at final release verification after the OpenAI CI key is set up.

## Staging evidence

- Use the staging web URL and a fixture shop owner sign-in. An authorised operator needs the GitHub `staging` environment or staging host login to confirm the current worker tag and retrieve sanitized job evidence. The Deploy workflow uses `DEPLOY_HOST`, `DEPLOY_HOST_KEY`, `DEPLOY_USER` and `DEPLOY_SSH_KEY`.
- Use authorised Meta test accounts and connected staging Messenger, Instagram and WhatsApp channels. For WhatsApp outside its reply window, use an approved test utility template. Record the deployed SHA and inbox intake, reconnect and delivery outcomes. Capture browser results at 360 and 1440 px.
- Verify inbound chat photos with the staged worker and its ClamAV socket. The operator needs read access to worker logs and the staging file store for the fixture shop, plus access to the staging host to confirm `DAKLY_CLAMD_SOCKET_DIR` and `CLAMD_SOCKET_PATH`. Send a clean JPEG from the Meta fixture and confirm the stored derivative opens with its original orientation and stripped metadata. Use the worker's scanner fixture to confirm a refusal creates no attachment link. Record job IDs and verdicts. Confirm that the API can also access the mounted socket by confirming a clean product photo, then verify that an infected test fixture produces no published photo.
- Keep staging credentials and fixture message contents out of the run record. Save provider timings separately from the local smoke, and schedule model timing with the final live eval session.

# Nagad billing sandbox checklist

Use a disposable shop on a sandbox deployment with its own database and queue and with the API and worker running. Use a plan renewal or an AI credit top-up.

- Set `NAGAD_BILLING_MODE=sandbox` for the API and worker.
- Set `NAGAD_BILLING_MERCHANT_ID`, `NAGAD_BILLING_PRIVATE_KEY` and `NAGAD_BILLING_PUBLIC_KEY` from the approved merchant's sandbox account. The private key belongs to the merchant. The public key comes from Nagad.
- Confirm the sandbox base URL with the merchant documents. Configure the HTTPS return URL for the deployment. An AI credit purchase supplies `<web-origin>/billing/ai-credits/<purchase-id>` as `merchantCallbackURL`. Plan renewal uses `<web-origin>/billing` as the browser return URL. The API accepts JSON callbacks at `POST /webhooks/payments/nagad`. The web return page does not forward browser parameters to that endpoint. Verify settlement through the worker.
- Confirm order ID length and allowed characters with the merchant documents. The current merchant reference is `DK-` plus a UUID, 39 characters. Test it with Initialise before confirming compatibility.

| Step                             | Expected result                                                                                                                                                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a Nagad payment            | Dakly creates one intent for the quoted amount. Initialise returns a signed and encrypted response with the payment reference and the same challenge.                                                                                     |
| Complete checkout setup          | Nagad returns `Success` and a hosted checkout URL. The intent becomes pending and the browser opens that URL.                                                                                                                             |
| Pay on the hosted page           | The browser returns to the supplied URL. Check the returned payment reference, status and merchant reference.                                                                                                                             |
| Verify and settle                | Nagad verification returns `Success`, the same order reference, the amount in taka and an issuer transaction reference. Dakly compares the reference and amount in poisha, marks the intent paid and applies the renewal or credits once. |
| Cancel or let the attempt expire | The subscription and credit balance stay as they were. Repeated callbacks or verification apply a completed payment once.                                                                                                                 |

For a local run without credentials, use a disposable database and queue. Set `NAGAD_BILLING_MODE=fake` on the API and worker. Starting a billing payment returns directly to the supplied callback URL. The verifier can settle the simulated payment across processes without a Nagad request. Production rejects fake mode. Shop merchant settings select their own environment.

Sandbox confirmation owed. Record the test date and result for each step once the merchant account is available.

## Shop payment links

- In the shop’s merchant panel, register the callback URL shown in Shop payments. Verify that the panel allows the checkout to return the browser to `<SHORT_LINK_BASE_URL>/pay/<short code>?return=1` when that URL has a different HTTPS origin or a dynamic path. Confirm the provider notification separately at `<web-origin>/api/webhooks/payments/nagad`.
- After the browser returns, reconcile the displayed status with server verification. A return carrying a success status must stay pending until Dakly verifies Nagad’s payment reference and amount.

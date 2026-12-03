# Nagad billing sandbox checklist

Use a disposable shop on a sandbox deployment with its own database and queue and with the API and worker running. The AI credit top-up is the billing entry point available today.

- Set `NAGAD_BILLING_MODE=sandbox` for the API and worker.
- Set `NAGAD_BILLING_MERCHANT_ID`, `NAGAD_BILLING_PRIVATE_KEY` and `NAGAD_BILLING_PUBLIC_KEY` from the approved merchant's sandbox account. The private key belongs to the merchant. The public key comes from Nagad.
- Confirm the sandbox base URL with the merchant documents. Configure the HTTPS return URL for the deployment. An AI credit purchase supplies `<web-origin>/billing/ai-credits/<purchase-id>` as `merchantCallbackURL`. Plan renewal uses `<web-origin>/billing` as the browser return URL. The API accepts JSON callbacks at `POST /webhooks/payments/nagad`. The web return page does not forward browser parameters to that endpoint. Verify settlement through the worker.
- Confirm order ID length and allowed characters with the merchant documents. The current merchant reference is `DK-` plus a UUID, 39 characters. Test it with Initialise before confirming compatibility.

| Step                             | Expected result                                                                                                                                                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a Nagad AI credit top-up   | Dakly creates one intent for the quoted amount. Initialise returns a signed and encrypted response with the payment reference and the same challenge.                                                                       |
| Complete checkout setup          | Nagad returns `Success` and a hosted checkout URL. The intent becomes pending and the browser opens that URL.                                                                                                               |
| Pay on the hosted page           | The browser returns to the supplied URL. Check the returned payment reference, status and merchant reference.                                                                                                               |
| Verify and settle                | Nagad verification returns `Success`, the same order reference, the amount in taka and an issuer transaction reference. Dakly compares the reference and amount in poisha, marks the intent paid and adds the credits once. |
| Cancel or let the attempt expire | No credits are added. Repeated callbacks or repeated verification of a completed intent do not add credits again.                                                                                                           |

For a local run without credentials, use a disposable database and queue. Set `NAGAD_BILLING_MODE=fake` on the API and worker. Starting a billing payment returns directly to the supplied callback URL. The verifier can settle the simulated payment across processes without a Nagad request. Production rejects fake mode. Shop merchant settings select their own environment.

Sandbox confirmation owed. Record the test date and result for each step once the merchant account is available.

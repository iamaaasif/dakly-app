# Payments and invoices

| Design                                                                        | 1440 px                                                           | 360 px                                                          |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------- |
| ![Payments and invoices design](../../screenshots/payments-and-invoices.webp) | ![Payments and invoices at 1440 px](billing-information-1440.png) | ![Payments and invoices at 360 px](billing-information-360.png) |

| Element                                         | Result                                                                                    |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Next payment card and View plan                 | Matched                                                                                   |
| Payment methods                                 | Nagad one-time payment link. Saved bKash and card controls wait on a later release (D51). |
| Billing information and VAT invoice description | Matched                                                                                   |
| Billed to and Send invoices to                  | Matched. The billing email is saved in the invoice snapshot.                              |
| Billing address                                 | Matched. The input spans the full card.                                                   |
| District and optional BIN                       | Matched. The inputs appear side by side at 1440 px.                                       |
| Mobile field order                              | The same five fields stack at 360 px. The desktop design is the available reference.      |

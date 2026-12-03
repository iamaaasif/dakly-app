# Orders and delivery

|           |                                                                                      |
| --------- | ------------------------------------------------------------------------------------ |
| Release   | 1                                                                                    |
| Status    | In progress                                                                          |
| Extension | Sales                                                                                |
| Code      | `packages/core/src/{orders,delivery}/`, `apps/web/src/features/{orders,order-link}/` |
| Tasks     | ORD-1 to ORD-6, ORD-9, ORD-10 (ORD-7 and ORD-8 are later)                            |

## Purpose

Takes an order from a chat, the order link or a person, confirms it with the customer, and tracks it to delivery.

The public order link page is outside release 1 scope. The implementation is kept for a later release.

Courier integration (booking through courier APIs, automatic parcel status, COD reconciliation) is not in release 1 (D21). In release 1 the shop books the courier itself and records it in Dakly.

## Decisions that change the PRD

The product requirements below are the PRD text from 12 November 2026. Where a later decision changed it, the decision wins:

- D21: courier booking through courier APIs, automatic parcel status, bulk booking, courier webhooks, payout matching and courier performance are not in release 1. Staff book the courier themselves and record the courier name and tracking code on the order. The courier text below is kept so the data model does not block the later release; it is marked "Later release".
- D14: advance payment links use bKash, Nagad or City Bank card through the shop's own merchant account, not SSLCommerz.
- Q7: Inquiry is a chat flag (`buyingInterest`), not an order stage, until Asif answers. Orders start at To confirm. Save as confirmed also records the move to To pack in the same request.
- Q13: synced Shopify and WooCommerce orders (ORD-R8) wait for Q13.
- D26: one order belongs to its buyer. Recipient name, phone and address are stored separately on that order. Confirmation and delivery do not merge contacts or replace buyer details; no OTP is required.

## Product requirements

### What it is for

Track every order from first question to money in hand, the way Bangladeshi COD sellers work: confirm, pack, book a courier, deliver, collect the COD, handle returns. Products and stock are in [05-products-and-stock.md](05-products-and-stock.md). Release 1, Sales extension.

### User stories

- As a seller, I want orders from chats, my order link, calls and my store in one pipeline, so nothing is forgotten.
- As a seller, I want to see which customers return parcels before I ship, so I can ask for an advance and stop losing delivery charges.
- Later release (D21): as a seller, I want to book Steadfast, Pathao or RedX for many orders in one tap and see tracking in Dakly.
- As a seller, I want to know how much COD the couriers still owe me (recorded by hand in release 1).
- As a seller, I want a link I can paste in any chat or post where customers place the order themselves.

### Screens

| Screen                                    | Elements                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Orders                                    | Subtitle; New order; one slim alert row above the tabs (orders waiting over 12 hours, high-risk orders without advance, COD still with couriers; each chip opens that view and a second press closes it); tabs with counts: Inquiries, To confirm, To pack, With courier, Delivered, Pending, On hold, Returned (Cancelled in the Filters popover); one card with search by name, phone or order number, a Source select, a sort select (newest or oldest first) and a Filters popover (courier, dates, cancelled); select for shipping labels. Order card: channel tile, buyer name (the recipient when no buyer is known, with "to <recipient>" after the age when they differ), #number, age, one customer badge (VIP when the buyer is a best customer, otherwise Repeat when the buyer ordered before, otherwise New), risk label, waiting badge, items, total, payment line (COD amount or "Advance ৳X, COD ৳Y"), next action button; the whole row opens the order. Inquiries rows show the chat's contact, customer kind (New, Repeat, VIP), the product shown and its price, and Make order, which opens that chat. Pointing at a tab loads it ahead; arrow keys move between tabs and Enter opens one. |
| Order detail                              | Source and time, buyer with Open profile, delivery recipient (name, phone, address, district), items, subtotal, delivery charge, discount, advance, COD to collect, stage timeline, courier and tracking ID with status, return reason, chat excerpt, actions (next stage action, Edit, Cancel, Mark returned, WhatsApp customer, Print invoice).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| New or edit order                         | Paste messages box ("Paste the customer's messages with phone, product and address" → Dakly fills the form, AI-filled fields highlighted); buyer (chat contact or explicit selection/entry); recipient same as buyer by default, with a deliver-to-someone-else option; recipient name, phone, address, area and district (sets delivery charge); delivery-phone return risk kept separate from buyer history; items (product, size with stock, qty, price); discount; advance; source; Save, Save as confirmed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Confirm order dialog                      | Customer, total, COD, risk label and reason; message preview (Bangla) to send by WhatsApp asking them to reply "হ্যাঁ", or by SMS with a confirm link; buttons: Send confirmation message, Mark confirmed (customer said yes by phone), Request advance by bKash, Record advance, Customer didn't confirm (cancels).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Book delivery dialog (later release, D21) | Release 1 shows a "Sent with courier" form instead: courier (Steadfast, Pathao, RedX, own delivery, other), tracking code (optional). The later dialog: selected orders list (name, area, COD), courier choice with starting price (Steadfast from ৳60 in Dhaka, ৳110 outside; Pathao from ৳60 / ৳120; RedX from ৳60 / ৳115; Own delivery), pickup today, total COD, Book.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Order link (public page)                  | Mobile page at dakly.shop/{store}/{product} or /{store} for the catalogue: shop name and logo, product photos, price, size picker with "only N left", quantity, buyer details, recipient same as buyer by default or separate recipient name, phone, address and district (shows delivery charge), payment (COD; optional bKash advance), Place order; thank-you screen with order number. Design needed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

### How it works

**Buyer and delivery recipient (D26, D27)**

The buyer is the contact who places the order. The delivery recipient may be the buyer or another person. Keep `orders.buyer_contact_id` linked to the buyer while the profile exists, snapshot their name in `buyer_name`, and store `recipientName`, `recipientPhone`, `recipientAddress` and `recipientArea` as an order snapshot. For self-delivery (the default), copy the chosen delivery details into that snapshot and save the supplied own phone on the buyer profile under D27 and the customer rules. This save happens during capture, before order creation or confirmation; it does not verify ownership, merge contacts or add marketing consent.

For a chat order, keep the originating buyer contact. For staff and public orders, identify or record the buyer separately from the delivery fields; do not use a recipient phone to resolve the buyer. If delivery is to someone else, do not fill the buyer profile with that recipient's number. If a self-delivery phone belongs to another contact, keep it on the draft or order and show staff a possible match. Leave both profiles and the buyer link unchanged and allow ordering, confirmation and delivery. An existing different buyer profile phone changes only through an explicit profile edit. Selecting delivery to someone else exposes the separate recipient fields.

Staff confirmation, confirmation replies or links, and marking delivery change the order status only. They do not merge contacts, reassign the order or overwrite profile details. No OTP is required. Later edits to the delivery snapshot leave the buyer link and profile unchanged. Later profile edits do not rewrite past delivery details.

Buyer purchase history, order counts, spend and marketing attribution use the buyer contact and count the order once. A recipient who is already a customer does not gain a purchase from receiving someone else's order. Existing parcel return-risk calculations remain scoped to the delivery phone and must be labeled separately from buyer history.

**Order stages and transitions**

| Stage        | Enters when                                                                          | Next action button                                                                            | Moves to                         |
| ------------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------- |
| Inquiry      | A chat shows buying interest (price shared, product card sent) but no complete order | Create order                                                                                  | To confirm                       |
| To confirm   | Order created by AI, by a person, from the order link, or synced unconfirmed         | Confirm                                                                                       | To pack                          |
| To pack      | Customer confirmed (said yes, confirmed by call, or paid advance)                    | Book delivery                                                                                 | With courier                     |
| With courier | Courier booked (status Pickup requested), or own rider assigned                      | Mark delivered (by hand in release 1; automatic from courier webhooks in the courier release) | Delivered or Returned            |
| Delivered    | Courier reports delivered, or marked by hand                                         | Money received (when COD is settled)                                                          | Stays Delivered, COD marked paid |
| Returned     | Courier reports returned, or marked by hand with a reason                            | None                                                                                          | Final                            |
| Cancelled    | Cancelled before shipping (customer didn't confirm, out of stock, duplicate)         | None                                                                                          | Final                            |

Staff can move an order back out of With courier or Delivered (also Partly delivered) to With courier, To confirm, On hold or To pack. The app asks first when the order is Delivered, except for Returned, which has its own reason form. Leaving Delivered takes back the COD collection (Money received returns to COD pending, or Advance paid when an advance was taken), clears the delivered quantities and restores the full COD amount after a partial delivery. Stock goes back to where it was before the step: leaving Delivered to With courier keeps the parcel shipped, and going to a stage before the courier reserves the units again. Each move writes the usual stage audit entry with the old stage, the new stage and the staff member. A move is allowed once: a repeat on an order already in the new stage is refused, so nothing is reversed twice. In the courier release, collecting COD again after a reopened order is delivered again fires Order paid a second time, and the workflow's re-entry rule decides whether that person enters again; a courier status update must not move an order that staff moved back by hand; the courier status is kept apart from the order stage.

Staff can also reopen a Returned order (to With courier, To confirm, On hold or To pack) and a Cancelled order (to To confirm, On hold or To pack), after a confirmation in the app. Reopening a Returned order takes the returned units off the shelf again unless the return was marked damaged, then follows the same path as leaving With courier or Delivered. If those units were sold meanwhile the move is refused and nothing changes. Payment goes back to what it was before the return (COD collected, Advance paid or Paid), and the delivered quantities and COD amount are restored as for Delivered. Reopening a Cancelled order reserves its stock again and is refused when there is not enough; an advance that cancelling turned into Refund due goes back to Advance paid. An order whose refund is already marked Refunded cannot be reopened. The tables above still describe Returned and Cancelled as final for couriers and automations: only staff reopen them, and the audit entry names the staff member.

Inquiry-only outcomes recorded for reporting: Lost inquiry, No response.

**Confirmation**

The confirm message is a WhatsApp utility template with order number, items, total including delivery, address and "reply হ্যাঁ to confirm". A "হ্যাঁ" (or yes, ji, ok, confirm, ঠিক আছে) reply moves the order to To pack. Without WhatsApp it goes by SMS with a one-tap confirm link instead, because Bangladesh A2P SMS cannot receive replies. No reply in 24 hours raises the "waiting over 12 hours" alert at 12 hours and suggests a call at 24.

When the AI opens the same draft again in the same chat, a later price offer it already sent can lower a line while the draft waits for confirmation and the saved regular price still matches. The AI gives the new total and asks the customer to confirm. The order history shows **AI price offer**. A retry does not raise a price or change a confirmed order.

**Return risk**

Computed from this store's own past parcels for the phone (Glossary). High return risk orders show "Ask for a small advance first"; Book delivery warns before booking a high-risk order with no advance. Cross-store or courier-network lookups are not used in release 1 (privacy decision).

**Courier booking (later release, D21)**

Release 1: staff book the parcel on the courier's own site, then use "Sent with courier" to record the courier and tracking code. The order detail shows the parcel weight (each item's product weight times its quantity) to type into that site; it is blank when any item's product has no weight. Delivered, Returned and Money received are marked by hand.

1. Each courier is connected once in Integrations with the merchant's own API keys.
2. Book sends: invoice (Dakly order number), recipient name, phone, address, district/area, COD amount, weight (the order's total parcel weight from the products, 0.5 kg when any product has none, editable), item description, note. Bulk booking sends one request per courier batch.
3. Dakly stores the consignment ID and tracking code, shows status Pickup requested, and polls status every 30 minutes (or receives webhooks where the courier offers them). Status maps to Dakly stages: in transit and out for delivery → With courier; delivered → Delivered; returned or cancelled by courier → Returned.
4. If "Courier updates" is on in Chats, the customer gets a message when the parcel ships and when it's out for delivery.
5. COD reconciliation: Delivered orders show COD pending until the courier's payment report (or the owner) marks them paid. The alert strip totals pending COD.

**Own delivery**

No booking; the order gets a rider name and moves to With courier; the rider or owner marks Delivered and Money received.

**Order link**

Public order links are outside release 1 scope. When enabled, each product with "Order link" on gets a URL. A buyer picks size and quantity, enters buyer details, and uses the same delivery details or enters a separate recipient. It arrives in To confirm with source Order link, records the buyer independently of the recipient phone, and reserves stock. Order-specific SMS or WhatsApp uses the chosen order contact details without granting access to unrelated orders. Self-delivery saves the buyer's own phone under D27; another recipient's phone remains only on the order. Rate limit 5 orders per delivery phone per day to stop spam. Built plain, with no design: the API serves the page at `/l/o/{store}/{product}` (the short link domain maps `/{store}/{product}` onto it), one product and one variant per order, cash on delivery, and the total is shown after ordering. A product with the order link off, a missing shop and another shop's product all give the same not-found page. Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`; without them production keeps the link closed.

### Business rules

| ID     | Rule                                                                                                                                                        |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ORD-R1 | Order numbers are per store, sequential from #1001.                                                                                                         |
| ORD-R2 | An order needs a valid phone (^01\[3-9\]\\d{8}$), a name, an address, a district and at least one item with a price.                                        |
| ORD-R3 | A tracked item's quantity can't exceed available stock unless a person ticks "Allow even though out of stock". The AI can never oversell.                   |
| ORD-R4 | Delivery charge comes from the district table in Knowledge (default ৳60 Dhaka, ৳120 outside; Gazipur, Narayanganj, Savar ৳100) and can be edited per order. |
| ORD-R5 | Items subtotal = sum of (quantity × unit price − line discount). COD to collect = items subtotal − order discount + delivery − advance, never negative.     |
| ORD-R6 | Duplicate check: same phone, same product, within 24 hours shows "Possible duplicate of #1060" before saving.                                               |
| ORD-R7 | Cancelling or returning puts stock back and records the reason; returned orders update the customer's return risk at once.                                  |
| ORD-R8 | Orders synced from Shopify or WooCommerce follow that store's status and are read-only in Dakly except courier details and notes.                           |

ORD-R3 status: the tick is stored as `orders.is_oversell_allowed`, but no order create or edit input carries it yet. Until it does, only manual orders may include an untracked product marked out of stock, and other sources are refused with `ORDER_ITEM_OUT_OF_STOCK`.

### States and edge cases

- Later release (D21): courier API error on booking: the order stays in To pack with "Booking failed: reason" and Retry.
- Partial delivery (marked by hand in release 1): mark Delivered with a note and a lower COD; show the difference.
- Customer changes size after confirming: Edit order re-checks stock and sends a new summary.
- Phone typed with Bangla digits or +880: normalised.

### Permissions

View Orders: see orders and history. Edit Orders: create, confirm, book, cancel, mark delivered or returned, record money.

### Events

order.created, order.confirmed, order.booked, order.status\_changed, order.delivered, order.returned, order.cancelled, cod.settled, product.stock\_changed, product.restocked, product.price\_missing. These feed automations (tab 6: Places an order, Pays for an order, Has their order shipped, Has their order canceled).

### Acceptance criteria

- Given Cotton Panjabi L has 2 available, when an order for 2 is created, then available shows 0 and the AI tells the next customer L is sold out.
- Given a customer with 3 returns out of 5 parcels, when their order is in To confirm, then it shows High return risk and the alert strip counts it until an advance is recorded.
- Later release (D21): given 3 orders in To pack, when the owner books Steadfast for all 3, then each gets a consignment ID, moves to With courier and shows Pickup requested.
- Given a delivered COD order of ৳2,510, when staff mark the COD collected, then COD with couriers drops by ৳2,510.
- Given a customer opens the order link and orders Women's Kurti S, then the order appears in To confirm with source Order link and the customer gets an SMS with the order number.

### Beyond the prototype

The prototype shows orders and courier steps with sample data. Nabik, SeloraX and Pathao Commerce show what Bangladeshi sellers expect from order operations.

| Addition                                                                                                                                                   | Why                                                       | Release |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------- |
| Profit per order: product cost, delivery charge paid to the courier, COD fee and payment fees, giving net profit per order and per period                  | Sellers care about profit, not revenue (Nabik shows this) | 1       |
| Later release (D21): COD reconciliation: match each courier payout to its orders, flag missing or short payments, and show "COD with couriers" per courier | Lost COD money is a top complaint                         | 1       |
| Advance payment link (delivery charge or full amount) by bKash, Nagad or City Bank card (D14), optional per order or for high return-risk buyers           | Reduces fake orders and returns                           | 1       |
| Printable invoices and shipping labels with barcode, in bulk                                                                                               | Daily packing work                                        | 1       |
| Duplicate order detection (same phone, same items within 24 hours)                                                                                         | Buyers often order twice in chat and the order link       | 1       |
| More couriers: eCourier and Paperfly after Steadfast, Pathao, RedX and Carrybee                                                                            | Coverage outside Dhaka                                    | 2       |
| Courier recommendation per order by district success rate and price, from the shop's own history                                                           | Lowers returns                                            | 2       |
| Daraz order import                                                                                                                                         | Many shops also sell on Daraz                             | 2       |

**Do not copy from the prototype:** order numbers, return-risk labels on sample buyers, courier charges and the sample stock counts. Return risk follows D12.

### Verified details from AiPraktor, Nabik and Wati (12 Nov 2026)

| Topic               | What they do                                                                                                                                                                                                                | Dakly rule                                                                                                                                                                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Order stages        | AiPraktor: Pending, On hold, Approved, Processing, Ready to ship, In transit, Delivered (Payment due or Payment collected, Partial delivered), Flagged (Pending return, Returned, Damaged), Cancelled by reason.            | Keep Dakly's stages (tab 5) and add: On hold (needs a reason and optional follow-up date: pre-order, can't reach customer, waiting for advance, customer asked to wait), Partial delivered, Damaged, and payment state (due or collected) separate from delivery state. |
| Cancellation notice | AiPraktor sends one cancellation notice in the chat, but not for duplicate, fake, test or wrong orders.                                                                                                                     | Same; cancel reasons are a fixed list and the notice is skipped for those four.                                                                                                                                                                                         |
| Advance payments    | AiPraktor records bKash or Nagad advances with method, amount, transaction id and screenshot; each transaction id can be used once; payments can be cancelled with a reason, never deleted; advances are deducted from COD. | Same rules, plus Dakly payment links where the shop connects a gateway.                                                                                                                                                                                                 |
| COD collection      | Collected status comes from some couriers automatically (not Steadfast), otherwise marked by hand; totals of due and collected per courier.                                                                                 | Same, plus payout matching (tab 5).                                                                                                                                                                                                                                     |
| Delivery charge     | Inside Dhaka and outside Dhaka (Savar, Keraniganj and Tongi count as outside); the AI never guesses and staff can override.                                                                                                 | Zones per shop: Inside Dhaka, Dhaka suburbs, Outside Dhaka by default, editable; area list maps to zones; the AI quotes only from the zone table.                                                                                                                       |
| Export and hand off | AiPraktor can export orders to CSV and lock them so a shop can use another system.                                                                                                                                          | Same, for shops that keep their own order system.                                                                                                                                                                                                                       |
| Pre-dispatch check  | Staff see the buyer's purchase history and separately the delivery-phone parcel history; courier-side history only when the courier returns it.                                                                             | Return risk from the shop's own parcels (D12); courier data shown only from official courier APIs.                                                                                                                                                                      |
| WhatsApp checkout   | Wati: a customer sends a cart from the WhatsApp catalog, then gets an address request and a payment message (India, beta).                                                                                                  | Release 2: WhatsApp catalog synced from Products; cart in WhatsApp creates a draft order and the address and payment steps.                                                                                                                                             |

Sources: [AiPraktor help](https://www.aipraktor.com/help), [Nabik](https://nabik.ai), [Wati auto checkout](https://support.wati.io/en/articles/11463061-how-to-enable-auto-checkout-and-collect-payment-for-my-catalog-orders)

## Prototype screens

Captured from the prototype on 13 Nov 2026 by opening each button, tab and dialog. Layout only: the numbers, names and some flows are sample data (see the next section).

**New order with paste and fill**

![New order with paste and fill](../design/screenshots/orders-and-delivery/new-order.webp)

**Order detail**

![Order detail](../design/screenshots/orders-and-delivery/1-high-risk-order-these-customers-return.webp)

**Inquiries tab**

![Inquiries tab](../design/screenshots/orders-and-delivery/inquiries-2.webp)

**To pack tab**

![To pack tab](../design/screenshots/orders-and-delivery/to-pack-2.webp)

**With courier tab**

![With courier tab](../design/screenshots/orders-and-delivery/with-courier-2.webp)

**Returned tab**

![Returned tab](../design/screenshots/orders-and-delivery/returned-1.webp)

**COD still with couriers**

![COD still with couriers](../design/screenshots/orders-and-delivery/5-780-cod-still-with-couriers-2-delivere.webp)

## Where the prototype is wrong or missing

The prototype is a concept with sample data. Build from this doc, not from the prototype, where they differ.

### Missing design: orders page

**Why it's needed.** "Orders" is a permission area in every role, the Support agent role "checks their orders", the counter-staff role "can view Orders", and the customer profile has an Orders tab. Dakly already syncs 8,960 orders from Shopify, but there is no page to see them.

**What to design.**

- **Order list**: order number, customer, items, total, payment (COD, bKash, card), status (pending, confirmed, shipped, delivered, returned, cancelled), source (Shopify, WooCommerce, Facebook, in-store), date; filters and search by order number or phone.
- **Order detail**: items with photos, delivery address, courier and tracking, payment, timeline of status changes and messages sent about this order (confirmation, shipping), link to the customer.
- **Attribution**: "This order counted for: New Kurti collection (WhatsApp, read Oct 16)", so owners can see why Analytics credits a campaign.
- **In-store and Facebook orders**: a simple "Add order" form for counter staff and orders taken in Messenger, since those don't come from Shopify. This is how offline shops get into Dakly.
- **Profile Orders tab**: the same list filtered to one customer.

**Answered by the PRD:** orders are created and edited in Dakly; only synced Shopify and WooCommerce orders are read-only (ORD-R8). The original question was: is Dakly a view of store orders (read-only, edits happen in Shopify), or can staff create and update orders? Read-only is much smaller, but in-store and Facebook orders need at least "Add order".

### Missing design: courier integration (later release, D21)

**Why it's needed.** The "Shipping confirmation" workflow promises "the courier tracking link", and "Review request" starts "when customers have their order shipped". Most Bangladeshi online shops ship with local couriers, and Shopify often doesn't know the tracking link. Without a courier connection, these workflows can't run.

**What to design.**

- **Integrations: Delivery section** with cards for the couriers the team picks (for example Pathao, Steadfast, RedX), each with connect by API key, status and last sync.
- **Status mapping**: which courier status counts as shipped, delivered, returned, so workflows can start on the right event.
- **Message variables**: {tracking\_link}, {courier\_name}, {delivery\_date} available in templates.
- **Order detail**: courier, tracking number and delivery timeline (ties to section 4).
- **New workflow triggers**: delivered, delivery failed, returned to sender. A "COD order returned" alert is valuable for shops because returns cost them money.

**States.** Courier not connected (workflow shows "Connect a courier to start"); tracking number missing on an order; courier API down.

### Missing design: customer confirm page (ORD-4)

**Why it's needed.** The COD confirmation SMS carries a link, and Bangladesh SMS cannot take a reply. The page behind the link has no design, so ORD-4 built it plain in the layout of the public opt-out page.

**What is built.** Store name and order number, the items with line totals, the total and the delivery address, then Confirm and Cancel. After a tap, one short result. A link that is used, unknown or for an order that is no longer in To confirm shows one neutral "This link no longer works" state. All text is Bangla with English beside it.

**What to design.** Branding with the shop logo, a clearer cancel step, a field for the customer to change the address, and the result states.

## Engineering

### Screens in release 1

![Orders](../design/screenshots/orders.webp)

Pipeline by stage with counts and return risk badges. To confirm includes On hold, and Delivered includes Partly delivered. Each combined tab counts both stages. Cards show the order age and use the total supplied by the API.
The pipeline URL keeps the stage, search, page cursor and selected order. Search uses the buyer or recipient name, order number or exact recipient phone for staff who can see full phones. The alert strip links to orders waiting over 12 hours, high-risk unconfirmed orders with no advance, and unpaid COD on delivered parcels. Counts cover the store. Each alert has a reason and an action that opens the matching orders. The out-of-stock alert waits for the low-stock read. Search has a visible label below the stage tabs. Filters sits beside it on wider screens and below it on phones. Filters opens source, courier and date controls and keeps their values in the URL. Use Filters to view cancelled orders. Date filters include both selected days in the shop’s time zone. The list shows up to two item lines. The order detail shows the recipient, buyer, each item and its line discount, amounts received, and the stage timeline. The detail header shows where the order came from and how long ago it was placed. Staff with Orders edit access can use Mark confirmed at the foot of the drawer for staff-managed orders in To confirm or On hold. Open high-risk orders with no advance include a prompt to ask for one.

Staff can put eligible orders on hold, return them to To confirm and confirm a cancellation from the drawer. They can also record courier dispatch, mark full or partial delivery, record a return and enter the COD they received. Each form opens over the drawer.

Staff with Orders edit can enter the buyer and delivery details, select variants with their stock shown, and save a new order in To confirm. With District Dhaka chosen, the Upazila list starts with Dhaka city (inside Dhaka) before the suburbs, and any other district starts with Rest of the district. The delivery quote shows as a sentence under the fields ("Delivery for this area is ৳60") until staff type their own charge. If an older shop has no zones, staff with store settings edit can set up the default zones while entering the order. Staff can also type the delivery charge instead: the order saves with no zone and the charge marked as typed. Couriers are not connected yet, so a typed charge is the normal path until a courier quote can prefill it. The AI still quotes only from the zone table and the saved order, never a typed charge it was not given. When Create finds a problem, the page scrolls to the first one and focuses it; a save error from the server gets the same treatment. New orders start with phone, name and address. The buyer is the recipient by default. Use Find a customer to select an existing buyer or Deliver to someone else to enter a separate recipient. Choose the product and size on each line to see the stock and price. The form shows the zone charge, allows an override and previews COD after any discount and advance received. The staff create request currently records a staff source. The source picker and the delivery zone name need API support. Division, District and Upazila stay until the Area field decision in #202. On the new order page, the Confirm now checkbox in Payment (Save as confirmed in the old dialog) creates the order in To pack in one request and records the confirmation in its history. Staff can edit eligible orders from the drawer. The editor shows current stock and keeps saved prices for existing items. Changing quantities updates reservations and recalculates COD. Changes to delivery details keep the saved items. If the order changed while the form was open, staff reopen it to see the current order before saving. The new order page takes its data from four routes. `GET /orders/customer-lookup` takes a typed `phone` or a picked `contactId` and returns the contact's name, the address and area (with its district) of the last order they received themselves, and how many open orders go to that phone. A member without See full phone numbers gets no match for a typed number. `GET /orders/catalogue/recent` returns the last five products sold. `GET /areas/search?search=` matches the start of an area name in English or Bangla and names the district, and `GET /areas/districts` lists every district for the City select. `POST /orders/fill-from-chat` reads a pasted chat with the fast AI tier and returns the name, phone, address and area with its district. The phone is kept only when it appears in the pasted text, the area only when it is exact or the only match, and the model has no price, quantity or product field, so a pasted chat can never change an amount. `pnpm --filter @dakly/core eval:models --jobs orderfill` runs the Bangla, Banglish and mixed cases against a live model. New orders are entered on the page `/orders/new` (New order opens it; the old dialog now only edits). A cart of product search and variant chips sits first, then the customer card with a paste-a-chat fill, then payment and notes, with a live summary beside it. Typing a full phone fills the name, address and area of a returning customer and warns about open orders to that number; a start of a number lists matching contacts. Filled fields are tinted until staff edit them. Ctrl+Enter or Cmd+Enter creates the order, the toast offers Create another, and leaving with unsaved details asks first. Removing a line shows Undo. The summary is a preview; the server recalculates every price, discount and stock check when the order is saved. The payment link waits for PAY-6.

The order link page customers see is not designed yet. Hide the prototype's courier connections and Book courier buttons in release 1; show a simple "Sent with courier" form instead.

### Print an order invoice (ORD-10)

Staff with Orders view can choose **Print invoice** in the order drawer. The invoice
opens in a new tab and brings up the browser print dialog once it loads. The preview
also has a Print invoice button. The invoice uses A4 portrait and shows the shop
name and phone, order number and date in the shop's time zone, the buyer and
delivery recipient, the saved item quantities, unit prices and line discounts, and
the item subtotal, delivery charge, order discount, advance paid and COD amount.
For a partial delivery it uses the saved delivered quantities, discounts and
subtotal, with the original unit prices. It leaves out lines with zero delivered
units. Staff without full-phone access see a masked recipient number.

The print page at `/orders/[orderId]/print` loads its data in the browser through
`GET /orders/:orderId/invoice`. [Desktop, phone and print evidence](../design/evidence/ord-10-invoice/).

### Print shipping labels (ORD-10)

Staff with Orders view and See full phone numbers can select up to 100 orders
using the checkboxes next to the order rows. The address keeps the selection when
staff change the stage, filters or page. The selected count and Clear selection
are shown above the list. Print shipping labels opens the batch preview in a new
tab and starts the browser print dialog after the labels load.

Each label gets one 100 × 150 mm portrait page. It shows the shop name and phone,
the saved recipient name, phone, address and district, the item count and the
order number as a Code 128 barcode with the number printed below it. The item
count uses saved delivered quantities where available.
The label shows the saved COD amount less any recorded collection. It shows Paid
when nothing is due, including for returned or cancelled orders. The courier
needs the full recipient phone to call about delivery.

The print page at `/orders/shipping-labels/print` loads through
`GET /orders/shipping-labels`. Staff without full phone access who open the print
page see “You need full phone access to print labels”. If any selected order can
no longer be read in the current shop, return to Orders and revise the selection
before printing.

### How it works

An order has two state fields: `stage` for fulfilment and `paymentStatus` for money.

| Stage                              | Next stages                                    | Stock effect on entering          |
| ---------------------------------- | ---------------------------------------------- | --------------------------------- |
| `to_confirm`                       | `to_pack`, `on_hold`, `cancelled`              | Reserve tracked items             |
| `on_hold` (reason, follow-up date) | `to_confirm`, `to_pack`, `cancelled`           | None                              |
| `to_pack`                          | `with_courier`, `on_hold`, `cancelled`         | None                              |
| `with_courier`                     | `delivered`, `partially_delivered`, `returned` | Ship (reserved → deducted)        |
| `delivered`, `partially_delivered` | `returned` (late return)                       | Partial: return undelivered units |
| `returned`                         | none                                           | Return units unless damaged       |
| `cancelled`                        | none                                           | Release reservations              |

`paymentStatus`: `cod_pending`, `advance_requested`, `advance_paid`, `paid`, `cod_collected`, `refund_due`, `refunded`.

The transition table lives in `packages/contracts/src/orders.ts` for the API and web app. The staff API supports confirming, holding, moving back to To confirm, and cancelling. ORD-9 adds dispatch and delivery actions. `OrdersService.changeStage` rejects disallowed transitions with `ORDER_STAGE_NOT_ALLOWED`. Moving a held order back to To confirm keeps its reservation. Cancellation releases the reservations recorded on the order, even if tracking has since been turned off. The stage change, audit entry (from, to, actor, reason), and event are written in the same transaction.

Staff with Orders edit can read the order catalogue. It gives product and variant names, variant prices, and available stock for the current shop. The order detail signals an open self-delivery match to staff who can see the full phone.

Product archive uses the same variant locks as order creation and edits. It returns `PRODUCT_HAS_OPEN_ORDERS` if any variant is on an order in To confirm, On hold or To pack.

On the pipeline, a row in To pack has a Book courier button for editors that opens the detail, where Sent with courier is the main action; a row in With courier has a Mark delivered button that sends the same stage change as the detail; delivered, returned and cancelled rows have no button because the name opens the detail; rows with a courier show its name; a returned row also shows the return date and reason. The risk badge shows only while an order can still change. The detail tracker fills Inquiry and Confirmed for To confirm, one more step for To pack and With courier, all five for Delivered, and none for Returned or Cancelled; the risk block shows the parcel counts ("Returned 2 of 3 parcels. Ask for an advance.") with a bar for the share received. Courier status text such as "In transit" waits for the courier release.

The order list uses an order-number cursor and returns counts for all stages. Each list item and the detail carry `parcelHistory` (`parcels` and `returned`, counted from this store's delivered, partly delivered and returned orders to the same recipient phone, which is what return risk uses), and each list item carries the courier, return reason and return time so a row can show them. The detail includes the recipient snapshot, items, and stage history. Staff without the full-phone permission see a masked recipient number.

Create order (`OrdersService.createOrder`, one transaction)

1. Validate with the contracts schema. Resolve the buyer contact from the chat or explicit buyer fields/selection. Normalise and snapshot the recipient phone and delivery details separately; never resolve or merge the buyer using another recipient's phone (D26). For self-delivery, save the supplied own phone on the resolved buyer under D27; a uniqueness conflict becomes a staff suggestion, not an order failure or reassignment.
2. Take the next order number from the store counter (starts at 1001).
3. Resolve the delivery charge: area → zone → charge. Staff may override; the AI may not.
4. Copy prices from the variants, compute COD = items − discount + delivery − advance (never below 0), reserve stock, warn on a likely duplicate (same phone and variant within 24 hours), emit `order.created`.
5. If the store's payment rule asks for an advance (always, or when return risk is High), create a payment intent and set `advance_requested`.

Staff without full-phone access do not see the linked duplicate order. The staff out-of-stock override waits for a rule for oversold stock at reservation, dispatch and cancellation.

Orders with source `khata_import` come only from the Khata Scanner import ([feature 13](13-physical-shop.md)): delivered and paid, no items, and recipient phone, address and district may be empty (the only source where they may). They are read-only records, never edited, moved or shipped.

Staff orders use `POST /orders` with an `Idempotency-Key`. During order capture, Orders edit access allows staff to record a new buyer and fill an empty own-phone field under D27. Editing a profile separately requires Customers edit access. A retry returns the existing order. With `confirm: true`, the same transaction records staff confirmation and the To confirm to To pack history entry. The order discount cannot exceed the item subtotal after line discounts. An advance above the total leaves zero COD. A save without confirmation starts in To confirm. Order numbers come from the locked store counter. Creating an order updates the buyer's timestamp so import undo keeps that contact. Staff can record money already received by hand. Cancelling an advance-paid order sets `refund_due` in the same transaction as the cancellation audit and stock release. Payment links and `advance_requested` wait for PAY-6. Order creation from a chat waits for CHAT-1.

Staff can edit items, discounts and the delivery snapshot in To confirm, On hold, and To pack before COD is collected. The buyer stays linked and their profile stays as it was. Changes to a recipient name or address keep the phone and charge unless staff supply new values. Choosing another area quotes its charge. New lines use the current variant price. Existing lines keep the price recorded on the order. The item and stock changes, totals, duplicate hint, and edit audit are saved together. The customer summary after confirmed edits waits for ORD-4. Adding items requires enough stock to reserve. A patch without items keeps the saved item rows and reservations. The editor can send the last seen order update time. If it no longer matches, the API rejects the edit. The Orders edit catalogue can read live availability by variant ID for existing order lines, including archived variants.

Confirmation: a WhatsApp utility template, or an SMS with a confirm link (SMS cannot receive replies). A yes reply on WhatsApp ("হ্যাঁ", yes, ji, ok, confirm, "ঠিক আছে") moves the order to `to_pack` when it is the contact's only order in `to_confirm`; with two, the AI asks which.

Sending with a courier (release 1): staff move the order to `with_courier` and may type the courier name (from a fixed list: Steadfast, Pathao, RedX, own delivery, other) and the tracking code. Staff mark the order delivered, partly delivered or returned by hand, and mark COD collected when the money arrives. The shipping update message to the customer includes the tracking code when there is one.

ORD-9 records dispatch through `POST /orders/:orderId/courier` and records the member who sent the parcel. Dispatch deducts reserved stock. A partial delivery records a note in the order history and each delivered quantity and returns the undelivered units to stock. A late return puts back only the delivered units. Damaged returns keep the units out of stock. The stage change and stock movement commit together. ORD-4 sends the shipping update from the stage event.

Partial delivery scales each line discount by the delivered quantity divided by the ordered quantity. It scales the order discount by the delivered item subtotal divided by the ordered item subtotal. Round each discount down to a whole poisha. Apply no share of the order discount when the original item subtotal is zero. Keep the delivery charge and advance, then recompute COD with a minimum of zero. The original quantities, prices and discounts stay on the order. The delivered quantities, discounts and subtotal are saved separately.

For example, an order has three items at ৳1,250 each, a ৳10 line discount, a ৳30.01 order discount, ৳60 delivery and a ৳200 advance. Two delivered items receive a ৳6.66 line discount, leaving ৳2,493.34 in items. Their share of the order discount is ৳20. COD becomes ৳2,333.34.

Staff can record the COD amount once after delivery. Returning an order with an advance, paid balance or collected COD sets `refund_due` in the return transaction. The order list and details compute return risk from completed parcels for the recipient’s phone in the same store. A partly delivered parcel counts as delivered for risk. A single past parcel is too little for a badge.

Later release (D21), kept here so the data model does not block it: courier connections with the shop's own keys, booking as an idempotent job per order, parcel status by webhook or polling, and COD reconciliation from courier payouts matched by consignment id. Do not build any of it in release 1.

Order link: a public page per store and product (`dakly.shop/{store}/{product}`). It posts to a public endpoint that finds the store from the slug on the server, needs a Turnstile token, allows 5 orders per phone per day and 30 per IP per hour, and calls the same `createOrder`.

### Customer confirm page (ORD-4)

`GET /l/c/<token>` shows the order and changes nothing, because phones fetch links to draw previews. Confirm and Cancel are `POST /l/c/<token>?answer=confirm|cancel`. The store comes only from the token: `order_confirmation_for_token` (SECURITY DEFINER, like `tracked_link_for_code`) finds the row by its sha256. The answer acts only on an order still in To confirm, marks the token used in the same transaction, and goes through `OrdersService.changeStage` with a system actor. Confirm records `confirmation_method = sms_link`; Cancel uses the reason `customer_cancelled` and releases the stock. An order in on hold, to pack (including one saved as confirmed) or any later stage, or one synced from a store, is left alone and the page shows the closed state. The answer never reads or changes the contact (D26). Limits: 60 taps a minute per IP and 10 per token.

In Messenger, the COD workflow sends Confirm order and Cancel order buttons. The button points to the send step, and the run supplies the order. The tap must come from the shop, buyer and Messenger identity that received the message. The same stage rules apply. Confirm records `confirmation_method = chat_reply`, and a repeated tap or a tap after the order moves on only replies with the current stage.

| Order stage      | Messenger reply                                           |
| ---------------- | --------------------------------------------------------- |
| To confirm       | এই অর্ডার এখন আর বদলানো যাবে না। দোকানের সঙ্গে যোগাযোগ করুন। |
| On hold          | অর্ডারটি আপাতত স্থগিত আছে।                                  |
| To pack          | অর্ডার নিশ্চিত হয়েছে। দোকান শীঘ্রই পাঠানোর ব্যবস্থা করবে।      |
| With courier     | অর্ডারটি কুরিয়ারের কাছে দেওয়া হয়েছে।                        |
| Delivered        | অর্ডারটি পৌঁছে দেওয়া হয়েছে।                                 |
| Partly delivered | অর্ডারের কিছু পণ্য পৌঁছে দেওয়া হয়েছে।                         |
| Returned         | অর্ডারটি ফেরত এসেছে।                                       |
| Cancelled        | অর্ডার বাতিল হয়েছে। দোকানকে জানিয়ে দেওয়া হয়েছে।            |

The To confirm reply applies when the button can no longer change the order, such as after a previous tap. It is also the fallback for any stage without its own reply.

### Delivery zones

ORD-2 adds delivery-zone create, list, edit and delete routes under Store settings,
and a paginated area list for any store member. Charges are integer poisha.
A district or upazila can belong to one zone. A more specific area overrides its
parent district; an unlisted area uses the default zone. Changing the default and
assigning areas are serialized per store. The default zone needs a replacement
before removal, and a zone used by orders cannot be deleted.

A new store gets these defaults when it is created, so its first order is not blocked. `POST /delivery-zones/initialize-defaults` sets up an empty store with Inside Dhaka
at 6,000 poisha, Dhaka suburbs at 10,000 and Outside Dhaka at 12,000. It refuses to
replace existing zones. Dhaka district is Inside Dhaka. Gazipur district,
Narayanganj district and Savar upazila are in Dhaka suburbs. Savar's mapping takes
precedence over its parent Dhaka district. The defaults use positions 0, 1 and 2.
GET routes never initialize or change settings.

This task adds the backend only. There is no delivery-settings image in the
current design folder, and no delivery-settings screen is added here.

### Rules

1. An order always has at least one item, a phone and an address.
2. Stage changes follow the table; nothing else.
3. Money is poisha; the COD amount is computed, never typed.
4. Moving to `with_courier` records who did it; courier name and tracking code are optional.
5. Return risk uses only the shop's own parcels (D12).
6. Cancelling after an advance sets `refund_due`.

### Permissions

`orders.view`, `orders.edit`; refunds need the `refund` flag.

### Events

Emits `order.created`, `order.stage_changed`, `order.confirmed`, `order.cod_collected`.

Removing a line from an editable order deletes that `order_items` row, adjusts its stock reservation, recalculates totals and writes the audit event in one transaction. The database role permits deletion; order stage and payment checks belong to the planned OrdersService. A customer purge detaches `contact_id` and `conversation_id` while preserving `buyer_name` and order history. Unknown buyer names remain null; recipient names never fill that gap.

### Data

`orders` (buyer in `buyer_contact_id`; delivery recipient as a snapshot per D26; `is_recipient_buyer` for D27; manual `courier` and `tracking_code` in release 1; `discount_code_id` when a shop discount code was used), `order_items` (`line_discount_poisha` is the whole discount on the line), `discount_codes` (the shop's own codes from a campaign offer, a workflow step or by hand), `sms_messages` (confirmation and update SMS sent outside a chat, kept 13 months), `store_counters`, `delivery_zones` (district and upazila ids from `bd_areas`), `bd_areas` (global reference data). The stage timeline reads `audit_log` ([ADR 0006](../adr/0006-history-folded-into-parent-rows.md)). Courier tables come with the courier integration in a later release. Full design: [docs/data](../data/README.md).

### Orders tabs, inquiries and notes (DSN-8)

- `GET /orders/tab-counts` returns the tab counts in one call: `inquiries`, `to_confirm`, `on_hold`, `to_pack`, `with_courier`, `delivered` (partly delivered included), `pending` and `returned`. On hold is its own tab; To confirm no longer includes held orders. An order in To confirm that is waiting for an advance payment shows only in Pending, not in To confirm, in both the count and the list.
- Pending is an order with `paymentStatus` `advance_requested` that is still To confirm, On hold or To pack. `GET /orders?paymentStatus=advance_requested` lists them.
- `GET /orders/inquiries` lists chats with buying intent and no order since: an open, snoozed or needs-you chat of a customer whose `hasBuyingInterest` is set or whose intent tag is price, size or stock, order or confirm, with no order from that customer (cancelled ones excluded) made after their last message. Each row has the channel, customer name, New, Repeat or Vip badge (Vip is lifecycle stage Best, as in the customer list), time of the last message, and the product the AI showed last with its price today. It takes `search` (name or phone) and `cursor`. A shop without Chats, or a member without chat access, gets an empty list and a zero count.
- Orders carry two free-text fields, each up to 500 characters: `note` (for the courier and the buyer) and `teamNote` (internal, never printed). Both are set when the order is created and while it can still be edited.

### Edge cases to test

- Marking delivered an order that is still `to_pack` is refused.
- Items edited after confirmation re-reserve the difference and send a new summary.

### Acceptance

- Given Rahim orders for Karim, then the order stays under Rahim and stores Karim's delivery details. Staff may confirm and mark it delivered without an OTP; neither action merges contacts or changes either profile.
- Given Karim orders for Rahim, then the order stays under Karim and stores Rahim's delivery details. Count that purchase once under Karim.
- Given the recipient already has a customer record, then receiving the parcel does not add this purchase, spend or attribution to that record or expose its unrelated orders to the buyer.
- Given a buyer has no phone and orders for someone else, then a valid recipient phone permits delivery without being copied to the buyer profile. Changing the recipient later leaves the buyer and purchase history unchanged.
- Given a buyer with no profile phone supplies an unused own phone for self-delivery, then save it on the buyer profile and order snapshot without verification or marketing consent. Later profile edits do not change the snapshot.
- Given a self-delivery phone conflicts with another contact, including a concurrent phone save, then preserve both profiles, keep the phone on the order, show staff a possible match, and allow order creation, confirmation and delivery without merging or moving purchase history.
- Given an order for ৳1,250 with ৳60 delivery and a ৳200 advance paid, then COD is ৳1,110.
- Given an order in `to_pack`, when staff mark it sent with Pathao and tracking code DP123, then it moves to `with_courier`, stock is deducted and the customer gets the tracking code.

## Open questions

Q7 (Inquiry as a stage).

## Orders pipeline export (ORD-10)

Export in the Orders header downloads a CSV or Excel file for the current stage, search and filters across all pages. Staff need both Orders view and Download customer lists. The recipient phone stays masked unless the staff member can see full phone numbers. The rules for exact phone search are the same as in the pipeline.

The file carries one row per saved order line. The columns are Order number, Order date, Stage, Buyer, Recipient, Phone, District, Product, Variant, Quantity, Unit price, Line discount, Delivery charge, Order discount, Advance and COD to collect. Order dates follow the shop time zone. Amounts come from the saved order and line snapshots, in taka. Each order-level amount is repeated on every line of the order. For a partial delivery, the file uses saved delivered quantities and discounts, keeping the saved unit prices.

CSV escapes text that could run as a spreadsheet formula, and Excel stores that content as text. A file can hold up to 50,000 order lines. Larger results ask staff to narrow the filters. Each successful export records who downloaded it and the number of rows.

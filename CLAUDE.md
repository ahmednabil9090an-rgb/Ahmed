# Fawaz copper sales - working notes

Ahmed Nabil, Section Head-Sales, Copper and Spare Parts. He writes in Egyptian Arabic.

## Quotations
- Data and price sources: `quote_items.py`. Build PDF + Excel with `python3 make_quotes.py`.
- One quotation per basement / site when the customer asks for them separately.
- Al Abrar insulation is always 9 mm AC tube.

## Sales orders in D365
One sales order per quotation. Customer PO number = the customer's PO/LPO, or the quotation reference.

This needs a session with Claude in Chrome on Ahmed's computer. A cloud coding session has no
browser access to D365: there, prepare the order sheet with `python3 make_d365_sheet.py`.

System: Microsoft Dynamics 365 F&O, company 10: https://fawaz.operations.dynamics.com/?cmp=10

### Hard rules
- Never Submit, Confirm, post or invoice unless Ahmed says so in chat. Only Save.
- On order lines touch only Item number, then Quantity, then Unit price.
- Search items by item code, never by description.
- Pipes are per pipe (5.8 m), coils per roll (15 m), AC tube per piece (1.8 m).
- When done, show a table (code, qty, unit price, net) and the order total, and check it equals the quote/PO total.

### 1. Create the order
1. Favourites > My Sales Order > New (Create sales order).
2. Customer account = customer code (C0001444 Forest United Co, C0004951 ANCO Construction,
   C0002449 Rayat Al Jazeera, C0004800 Specialities Kumex). Given a name only, look it up.
3. Sales category = Direct Sales. Site = TRADING. Warehouse = 10500308.
4. Customer PO number = the PO/LPO number given; if none, "P.O".
5. Sales responsible: type "AHMED NABIL", pick "Ahmed Nabil Mohamed Abdalla" (personnel 3521).
   Typing only "AHMED" fails. Sales taker is the same person (prefilled).
6. OK. Click Edit if the order opens read-only.

### 2. Lines
- Each item: Add line > Item number > Tab > Quantity > Unit price. Verify net = qty x price.
- Discount is the LAST line: item 99520002, Quantity -1, Unit price = discount amount.
- "Autoreservation" popup (not enough stock): OK, keep the ordered quantity, report the short items.
- "Overwrite prices and discounts" popup: set Unit price to No, then OK.
- Adding more of an item already on the order: raise the existing line, never a duplicate.
- Grid scrolls sideways. After Add line wait 3-5 s, click the Item number cell and confirm focus
  before typing. If a value did not land, retry on the same row.

### 3. JobNumber (mandatory)
1. Favourites > Financial dimensions > JobNumber > Dimension values > New >
   value = the sales order number (e.g. SO-100090461) > Save. Skip if it exists.
2. Sales order > Header tab > Financial dimensions (bottom) > JobNumber = same SO number
   (next to Employee 3521) > Save.

### 4. Refresh and fix
- On Lines click Refresh. The system usually resets prices (once also quantities). Re-enter
  quoted unit prices and the discount price, fix quantities (No to "Overwrite prices"). Save.
- Prices also reset after Submit to workflow; re-enter them then.

### Balance order (partly delivered PO)
Read the invoices given (or Invoice journal filtered by customer), subtract invoiced quantities
per item from the PO, show the calculation first, then create a new order for the balance at PO prices.

### Item codes (copper store 10500308)
- NWM pipe 5.8m K: 3/8 15120237, 1/2 15120236, 5/8 15120235, 3/4 15120234, 7/8 15120248,
  1-1/8 15120233, 1-3/8 15120232, 1-5/8 15120231, 2-1/8 15120249
- NWM/Crane pipe 5.8m L: 3/8 15120245, 1/2 15120253, 5/8 15120252, 3/4 15120242, 7/8 15120243,
  1-1/8 15120244, 1-5/8 15120247
- Frego pipe 5.8m L: 3/8 15120599, 1/2 15120598, 5/8 15120597, 3/4 15120596, 7/8 15120595,
  1-1/8 15120594, 1-3/8 15120601
- Coils 15m: Crane/NWM 5/8x0.035 15100157, Frego 7/8x0.032 15100410, Frego 1/2x0.028 15100462,
  Frego/Ruby 5/8x0.028 15100414, Frego/Ruby 3/4x0.030 15100412
- AC tube 13mm x 1.8m: 3/8 20120566, 1/2 20120567, 5/8 20120568, 3/4 20120569, 7/8 20120574,
  1-1/8 20120570, 1-3/8 20120571, 1-5/8 20120572, 2-1/8 20120573
- AC tube 9mm: 1/4 20120562, 3/8 20120556, 1/2 20120560, 5/8 20120557, 3/4 20120558,
  7/8 20120561, 1-1/8 20120559, 1-3/8 20120563, 1-5/8 20120564
- AC tube 19mm: 1/4 20122067, 3/8 20120920, 1/2 20120921, 5/8 20120922, 3/4 20120923,
  7/8 20120924, 1-1/8 20120925, 1-3/8 20120926, 1-5/8 20120927, 2-1/8 20120928
- Sales discount: 99520002

A code not listed: look it up in D365 by code; if not found, ask.

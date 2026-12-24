"""Text for Claude in Chrome: bring the EXISTING Al Abrar sales orders up to date."""

import quote_items

HEAD = """The 4 Al Abrar sales orders ALREADY EXIST in D365 (https://fawaz.operations.dynamics.com/?cmp=10).
Do NOT create new orders. Update the existing ones to match the lists below.

STEP 1 - REVIEW ONLY, CHANGE NOTHING
- In My Sales Order find each order by its Customer PO number (or by customer "Al Abrar").
- Show me a table per order: item, current qty, new qty, current price, new price, action
  (keep / change qty / change price / add line / remove line).
- Tell me if any order is submitted, confirmed, picked, delivered or invoiced, or if you cannot
  tell which order is which. Then wait for my OK.

STEP 2 - AFTER MY OK
- Change quantity on the existing line. Never add a duplicate line for an item.
- Add only missing items: Add line > Item number > Tab > Quantity > Unit price.
- Remove only the lines I approved as "remove line".
- "Overwrite prices" popup: Unit price = No, then OK.
- "Autoreservation" popup: OK, keep the quantity, tell me which items are short.
- Save, click Refresh, re-enter any price or quantity the system changed, Save again.
- Save only. Never Submit, Confirm, post or invoice.
- Show each order's SO number and total, and check it equals the total below.

Target lines: item | qty | unit price (KD)
"""


def main():
    out = [HEAD]
    for q in quote_items.all_quotes():
        total = sum(i["qty"] * i["price"] for i in q["items"])
        out.append(f"PO {q['ref']} ({q['to'].split(' - ')[1]}) - TOTAL {total:.3f}")
        out += [f"{i['code']} | {i['qty']} | {i['price']:.3f}" for i in q["items"]]
        out.append("")
    with open("chrome_paste_al_abrar.txt", "w", encoding="utf-8") as f:
        f.write("\n".join(out))
    print("\n".join(l for l in "\n".join(out).splitlines() if l.startswith("PO ")))


if __name__ == "__main__":
    main()

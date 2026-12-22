"""Write d365_sales_orders.md: what to key into D365, one order per quotation."""

import quote_items


def main():
    out = [
        "# Sales orders to create - Al Abrar Co",
        "",
        "Follow the D365 order-entry instructions. One order per quotation.",
        "Customer account: look up \"Al Abrar\" by name.",
        "Customer PO number: the quotation reference shown on each order.",
        "Save only. No Submit, Confirm or invoice.",
    ]
    for q in quote_items.all_quotes():
        ready = [i for i in q["items"] if i["price"] is not None and i["code"]]
        held = [i for i in q["items"] if i not in ready]
        out += ["", f"## {q['to']} - Customer PO number: {q['ref']}", "",
                "| # | Item number | Description | Qty | Unit price | Net |",
                "|---|---|---|---|---|---|"]
        total = 0.0
        for n, i in enumerate(ready, 1):
            net = i["qty"] * i["price"]
            total += net
            out.append(f"| {n} | {i['code']} | {' '.join(i['desc'])} | "
                       f"{i['qty']} | {i['price']:.3f} | {net:.3f} |")
        out += ["", f"Order total for the lines above: **{total:.3f} KD**"]
        if held:
            out += ["", "Held back (do not enter until confirmed):"]
            for i in held:
                why = "no price" if i["price"] is None else "wall thickness / item number"
                price = "" if i["price"] is None else f" at {i['price']:.3f}"
                out.append(f"- {' '.join(i['desc'])}: {i['qty']}{price} - {why}")
    with open("d365_sales_orders.md", "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    print("\n".join(l for l in out if l.startswith(("## ", "Order total"))))


if __name__ == "__main__":
    main()

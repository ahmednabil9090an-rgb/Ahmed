"""
AK Villa - handwritten enquiry dated 19-Dec-2026.

Quoted here: the straight-length copper pipe only.

Left off on instruction - the non-copper block under the insulation on the
enquiry: 4-core wire 30 m, grey tape 16 pcs, brazing rod 3 packets,
PVC pipe 3/4" 20 pcs.

Left off pending information, not on instruction:
  copper pipe coil   3/4" 3 rolls, 3/8" 3 rolls   - standard and price needed
  "Copper P t--p"    7/8" 14 pcs, 5/8" 2 pcs      - item not legible
  insulation foam    7/8" 40, 3/4" 48, 3/8" 45    - no price on file

Unit prices
-----------
7/8", 5/8", 3/8" : as quoted to this customer on 22-Nov-2026 (0064 / 0065).
1/2", 3/4"       : not on those, derived on the same basis - landed cost
                   from invoice NW-261006A x 1.25, rounded up to 0.100.
                   1/2" 12.438 -> 15.600     3/4" 19.326 -> 24.200
"""

import quote_template as qt

REF = "0095/ACR/26/AN"
DATE = "12/22/2026"

# key -> (description lines, unit price KD)
PIPE = {
    "78": (['NWM COPPER PIPE 7/8"   OD X 0.065"WT', "X5.8 Mtr K"], 37.000),
    "34": (['NWM COPPER PIPE 3/4"   OD X 0.049"WT', "X5.8 Mtr K"], 24.200),
    "58": (['NWM COPPER PIPE 5/8"   OD X 0.049"WT', "X5.8 Mtr K"], 20.600),
    "12": (['NWM COPPER PIPE 1/2"   OD X 0.049"WT', "X5.8 Mtr K"], 15.600),
    "38": (['NWM COPPER PIPE 3/8"   OD X 0.035"WT', "X5.8 Mtr K"], 8.500),
}

ENQUIRY = [("78", 13), ("34", 1), ("58", 2), ("38", 8), ("12", 6)]


def main():
    items = []
    for key, qty in ENQUIRY:
        desc, price = PIPE[key]
        items.append({"desc": desc, "unit": "Nos", "qty": qty, "price": price})

    quote = {
        "to": "Al Abrar Co - AK Villa",
        "attn": "",
        "email": "",
        "from": "AHMED NABIL",
        "ref": REF,
        "date": DATE,
        "items": items,
    }
    out = "0095 - Al Abrar Co - AK Villa.pdf"
    total = qt.build(quote, out)
    print(f"{out:40s}  {len(items)} lines   KD {total:9.3f}")


if __name__ == "__main__":
    main()

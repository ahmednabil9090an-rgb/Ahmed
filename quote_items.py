"""
Al Abrar Co - the four open enquiries and the price behind every line.

price None means the price is not settled yet: the cell is left empty on
both the PDF and the spreadsheet, and the line stays out of the total.

Sources
-------
pipe 7/8", 5/8", 3/8"  quoted to this customer 22-Nov-2026 (0064 / 0065)
pipe 3/4", 1/2"        derived - landed cost NW-261006A x 1.25, rounded up
                       to 0.100.  3/4" 19.326 -> 24.200   1/2" 12.438 -> 15.600
coil 3/4", 3/8"        given by Ahmed, 22-Dec-2026
elbow / coupling       list price on 0091/ACR/26/AN, before its lump discount
elbow / coupling 3/8"  derived - one step below 1/2" on that same list
P-trap, insulation     given by Ahmed, 22-Dec-2026 (5/8" foam still open)
"""

# key -> (description lines, unit, unit price KD or None)
CATALOGUE = {
    # ---- pipe, ACR Type K, 5.8 m ----------------------------------------
    "pipe78": (['NWM COPPER PIPE 7/8"   OD X 0.065"WT', "X5.8 Mtr K"], "Nos", 37.000),
    "pipe34": (['NWM COPPER PIPE 3/4"   OD X 0.049"WT', "X5.8 Mtr K"], "Nos", 24.200),
    "pipe58": (['NWM COPPER PIPE 5/8"   OD X 0.049"WT', "X5.8 Mtr K"], "Nos", 20.600),
    "pipe12": (['NWM COPPER PIPE 1/2"   OD X 0.049"WT', "X5.8 Mtr K"], "Nos", 15.600),
    "pipe38": (['NWM COPPER PIPE 3/8"   OD X 0.035"WT', "X5.8 Mtr K"], "Nos", 8.500),
    # ---- coil, 15 m ------------------------------------------------------
    "coil34": (['NWM COPPER COIL 3/4"   OD X 0.035"WT', "X 15 Mtr"], "Roll", 33.000),
    "coil38": (['NWM COPPER COIL 3/8"   OD X 0.024"WT', "X 15 Mtr"], "Roll", 14.500),
    # ---- fittings --------------------------------------------------------
    "elb78": (['Copper Elbow 7/8"  90\u2070'], "Nos", 0.400),
    "elb58": (['Copper Elbow 5/8"  90\u2070'], "Nos", 0.250),
    "elb38": (['Copper Elbow 3/8"  90\u2070'], "Nos", 0.160),
    "cpl78": (['Copper Coupling 7/8"'], "Nos", 0.350),
    "cpl58": (['Copper Coupling 5/8"'], "Nos", 0.220),
    "cpl38": (['Copper Coupling 3/8"'], "Nos", 0.160),
    "trap78": (['Copper P-Trap 7/8"'], "Nos", 2.500),
    "trap58": (['Copper P-Trap 5/8"'], "Nos", 1.500),
    # ---- insulation ------------------------------------------------------
    "ins78": (['Insulation Foam 7/8"'], "Nos", 0.230),
    "ins34": (['Insulation Foam 3/4"'], "Nos", 0.195),
    "ins58": (['Insulation Foam 5/8"'], "Nos", None),   # not given yet
    "ins38": (['Insulation Foam 3/8"'], "Nos", 0.130),
}

# D365 item numbers. Al Abrar insulation is all 9 mm AC tube (Ahmed).
ITEM_CODES = {
    "pipe78": "15120248",
    "pipe34": "15120234",
    "pipe58": "15120235",
    "pipe12": "15120236",
    "pipe38": "15120237",
    "coil34": "15100164",
    "coil38": "15100161",
    "elb78": "15111026",
    "elb58": "15111025",
    "elb38": "15111023",
    "cpl78": "15111033",
    "cpl58": "15111031",
    "cpl38": "15111029",
    "trap78": "15111035",
    "trap58": "15111078",
    "ins78": "20120561",
    "ins34": "20120558",
    "ins58": "20120557",
    "ins38": "20120556",
}

SELLER = "AHMED NABIL"
DATE = "12/22/2026"

# ref, customer line, [(catalogue key, qty), ...]
# 23-Dec-2026: B3 is wanted twice, so its quantities are doubled; AK Villa
# pipe cut to 4 x 7/8" and 4 x 3/8", the other sizes struck off.
QUOTES = [
    ("0092/ACR/26/AN", "Al Abrar Co - B1", [
        ("pipe78", 19), ("pipe58", 16), ("pipe38", 34),
        ("elb78", 15), ("elb58", 10),
        ("cpl78", 15), ("cpl58", 10), ("cpl38", 20),
        ("ins78", 60), ("ins58", 50),
    ]),
    ("0093/ACR/26/AN", "Al Abrar Co - B2", [
        ("pipe78", 6), ("pipe58", 15), ("pipe38", 23),
        ("elb78", 15), ("elb58", 10),
        ("cpl78", 5), ("cpl58", 10), ("cpl38", 15),
        ("ins78", 20), ("ins58", 50),
    ]),
    ("0094/ACR/26/AN", "Al Abrar Co - B3", [
        ("pipe78", 20), ("pipe58", 22), ("pipe38", 36), ("pipe12", 8),
        ("elb78", 20), ("elb58", 20), ("elb38", 20),
        ("cpl78", 14), ("cpl58", 16), ("cpl38", 30),
        ("ins78", 70), ("ins58", 70),
    ]),
    # AK Villa - the non-copper block under the insulation on the enquiry
    # (4-core wire, grey tape, brazing rod, PVC pipe) is left off on
    # instruction.
    ("0095/ACR/26/AN", "Al Abrar Co - AK Villa", [
        ("pipe78", 4), ("pipe38", 4),
        ("coil34", 3), ("coil38", 3),
        ("trap78", 14), ("trap58", 2),
        ("ins78", 40), ("ins34", 48), ("ins38", 45),
    ]),
]


def rows(keys_qty):
    """Expand [(key, qty)] into the row dicts the writers take."""
    out = []
    for key, qty in keys_qty:
        desc, unit, price = CATALOGUE[key]
        out.append({"key": key, "desc": desc, "unit": unit,
                    "qty": qty, "price": price,
                    "code": ITEM_CODES.get(key)})
    return out


def all_quotes():
    for ref, to, keys_qty in QUOTES:
        yield {
            "to": to,
            "attn": "",
            "email": "",
            "from": SELLER,
            "ref": ref,
            "date": DATE,
            "items": rows(keys_qty),
        }

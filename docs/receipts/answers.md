# Test receipts: what a correct reading finds

Made by `scripts/receipts/make-receipts.ts` from `tests/fixtures/receipts.ts`. Print `receipts-to-print.pdf` (A4, actual size, not "fit to page"), cut along the dashed lines and photograph each receipt flat, in good light.

## Receipt 01 (CASSA ITALIA 300, 23/11/2026)

The plain case: quantity, name and line total on one line.

| Menu item | Quantity |
| --- | --- |
| Margherita | 14 |
| Diavola | 7 |
| Quattro Formaggi | 5 |
| Capricciosa | 4 |
| Cola 33cl | 11 |
| Beer 33cl | 9 |
| Tiramisu | 3 |

## Receipt 02 (TillPro X2, 24/11/2026)

Name on one line, quantity x price = total on the next.

| Menu item | Quantity |
| --- | --- |
| Margherita | 9 |
| Prosciutto e Funghi | 6 |
| Marinara | 3 |
| House red glass | 8 |
| House red bottle | 2 |
| Cola 33cl | 6 |

## Receipt 03 (SIMPLEPOS, 25/11/2026)

Item counts only, no prices: name first, quantity at the end.

| Menu item | Quantity |
| --- | --- |
| Margherita | 11 |
| Diavola | 5 |
| Prosciutto e Funghi | 4 |
| Beer 33cl | 10 |
| Takeaway box | 6 |

## Receipt 04 (RISTOMATIC, 26/11/2026)

Lines grouped under category headings, which are not items.

| Menu item | Quantity |
| --- | --- |
| Margherita | 12 |
| Diavola | 6 |
| Quattro Formaggi | 3 |
| Cola 33cl | 7 |
| Beer 33cl | 8 |
| House red glass | 5 |
| Tiramisu | 2 |

## Receipt 05 (CASSA ITALIA 300, 27/11/2026)

Extras printed under their pizza, and a cancelled line.

| Menu item | Quantity |
| --- | --- |
| Margherita | 15 |
| Extra mozzarella | 3 |
| Diavola | 8 |
| Extra salami | 2 |
| Capricciosa | 5 |
| Beer 33cl | 12 |

## Receipt 06 (TillPro X2, 28/11/2026)

A busy Saturday with a discount line and a service charge.

| Menu item | Quantity |
| --- | --- |
| Margherita | 21 |
| Diavola | 11 |
| Quattro Formaggi | 8 |
| Capricciosa | 7 |
| Beer 33cl | 18 |
| Service charge | 4 |

## Receipt 07 (KASSA 9000, 30/11/2026)

Long names that the till wraps onto a second line, and a name cut short.

| Menu item | Quantity |
| --- | --- |
| Prosciutto e Funghi | 5 |
| Quattro Formaggi | 4 |
| Margherita | 10 |
| House red bottle | 3 |
| PROSCIUTTO E FUNGHI CON BORDO RIPIENO (not on the menu: goes to Needs recipe) | 3 |

## Receipt 08 (RISTOMATIC, 1/12/2026)

Items the menu does not know yet (they go to Needs recipe).

| Menu item | Quantity |
| --- | --- |
| Margherita | 9 |
| Marinara | 2 |
| Cola 33cl | 5 |
| Panna cotta | 3 |
| CALZONE (not on the menu: goes to Needs recipe) | 4 |
| ACQUA NATURALE (not on the menu: goes to Needs recipe) | 9 |

## Receipt 09 (SIMPLEPOS, 2/12/2026)

Lower-case names and quantities over ten.

| Menu item | Quantity |
| --- | --- |
| Margherita | 23 |
| Diavola | 12 |
| Capricciosa | 9 |
| House red glass | 14 |
| Cola 33cl | 17 |
| Beer 33cl | 21 |

## Receipt 10 (CASSA ITALIA 300, 3/12/2026)

Only totals and payment types: no items, so the app cannot use it.

Expected: the app says the report has only totals and imports nothing.


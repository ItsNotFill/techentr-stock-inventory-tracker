import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import Decimal from "decimal.js";
import { and, eq, like, sql } from "drizzle-orm";
import {
  approveCount,
  saveCountEntries,
  startCount,
  submitCount,
} from "../../lib/counts";
import { runAsUser, type Tx } from "../../lib/db/rls";
import {
  countSessions,
  ingredients,
  menuItems,
  packSizes,
  purchaseOrders,
  salesImports,
  subRecipes,
  suppliers,
} from "../../lib/db/schema";
import { logDelivery } from "../../lib/deliveries";
import {
  confirmImport,
  parseCsv,
  prepareImport,
  previewImport,
} from "../../lib/imports";
import { zonedTimeToUtc } from "../../lib/imports/time";
import { stockAt, stockOf } from "../../lib/ledger";
import { saveRecipe } from "../../lib/menu";
import {
  createPurchaseOrder,
  markPurchaseOrderSent,
  receivePurchaseOrder,
  savePurchaseOrder,
  saveSupplier,
} from "../../lib/purchasing";
import { saveSubRecipe } from "../../lib/sub-recipes";
import { logWaste } from "../../lib/waste";
import { SEED_COLUMN_MAP, SEED_DAY, SEED_INGREDIENTS, SEED_MENU } from "./data";
import type { SeedDb } from "./setup";

/**
 * Three weeks of a busy pizzeria for the team demo restaurants (stage 9), on
 * top of seedRestaurant's sample day: suppliers, prep recipes in the pizzas,
 * a day of sales every day, deliveries that keep the shelves stocked, some
 * waste by different staff, a weekly count approved by the manager, a count
 * waiting for approval and one in progress. Everything goes through the same
 * library code as the screens, as the person who would do it, so RLS and the
 * ledger rules apply and every figure adds up.
 *
 * Deterministic: the same `seedKey` and dates give the same sales. The
 * history part runs once per restaurant (it looks for its own imports);
 * suppliers, prep recipes and the pizza recipes are brought back every run,
 * because seedRestaurant rewrites the recipes. If a run stops halfway, the
 * history is left half built: run `npm run team:accounts -- <password> --reset`.
 */

export type TeamHistoryOptions = {
  locationId: string;
  timezone: string;
  ownerId: string;
  managerId: string;
  /** At least three: they take turns delivering, wasting and counting. */
  staffIds: string[];
  /** Makes the generated sales differ per restaurant, the same on every run. */
  seedKey: string;
  log?: (line: string) => void;
};

const HISTORY_FILE_PREFIX = "team-sales-";
/** The app accepts deliveries and waste at most 31 days back. */
const MAX_HISTORY_DAYS = 27;

type Ymd = { year: number; month: number; day: number };

// ---------------------------------------------------------------------------
// Suppliers, and who delivers what

const SUPPLIERS = [
  {
    key: "dairy",
    values: {
      name: "Caseificio Rossi",
      contactName: "Marta Rossi",
      email: "orders@caseificio-rossi.example.com",
      phone: "+31 20 555 0101",
      notes: "Delivers before 10:00.",
    },
    ingredients: ["Mozzarella", "Gorgonzola", "Parmesan", "Fontina"],
    weekdays: [1, 3, 5], // Monday, Wednesday, Friday
  },
  {
    key: "dry",
    values: {
      name: "Molino & Dispensa",
      contactName: "Luca Bianchi",
      email: "ordini@molino-dispensa.example.com",
      phone: "+31 20 555 0102",
      notes: null,
    },
    ingredients: [
      "Flour tipo 00",
      "Tomato passata",
      "Olive oil",
      "Black olives",
      "Pizza box",
    ],
    weekdays: [2], // Tuesday
  },
  {
    key: "fresh",
    values: {
      name: "Ortofrutta Verdi",
      contactName: "Giulia Verdi",
      email: "giulia@ortofrutta-verdi.example.com",
      phone: "+31 20 555 0103",
      notes: "Order by 16:00 for the next morning.",
    },
    ingredients: ["Basil", "Mushrooms"],
    weekdays: [2, 5], // Tuesday, Friday
  },
  {
    key: "meat",
    values: {
      name: "Salumeria Ferri",
      contactName: "Paolo Ferri",
      email: null,
      phone: "+31 20 555 0104",
      notes: null,
    },
    ingredients: ["Spicy salami", "Cooked ham"],
    weekdays: [2, 5],
  },
  {
    key: "drinks",
    values: {
      name: "Bevande Nord",
      contactName: null,
      email: "sales@bevande-nord.example.com",
      phone: null,
      notes: "Minimum order EUR 150.",
    },
    ingredients: ["Cola 33 cl can", "Beer 33 cl bottle", "House red wine"],
    weekdays: [4], // Thursday
  },
] as const;

// ---------------------------------------------------------------------------
// Prep recipes: the pizzas use dough and sauce made in the kitchen

const PREP_DOUGH = {
  name: "Pizza dough",
  baseUnit: "g" as const,
  yield: "9800", // 6 kg flour, water and oil make about 9.8 kg: 260 g per pizza uses 160 g flour
  category: "Prep",
  lines: { "Flour tipo 00": "6000", "Olive oil": "190" },
};
const PREP_SAUCE = {
  name: "Tomato sauce",
  baseUnit: "ml" as const,
  yield: "5000",
  category: "Prep",
  lines: { "Tomato passata": "4800", "Olive oil": "100", Basil: "20" },
};
/** Raw dough per pizza in SEED_MENU is 160 g flour and 5 ml oil: 260 g of dough. */
const DOUGH_PER_PIZZA = "260";

// ---------------------------------------------------------------------------
// What sells

const PIZZAS: [string, number][] = [
  ["Margherita", 30],
  ["Diavola", 16],
  ["Prosciutto e Funghi", 14],
  ["Quattro Formaggi", 13],
  ["Capricciosa", 12],
  ["Marinara", 7],
];
/** Orders per day by weekday (Sunday first). */
const ORDERS_BY_WEEKDAY = [22, 12, 13, 15, 17, 25, 28];

/** A small, seedable random number generator (mulberry32), so every run sells the same. */
function randomFrom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(random: () => number, weighted: [T, number][]): T {
  const total = weighted.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [value, weight] of weighted) {
    roll -= weight;
    if (roll < 0) return value;
  }
  return weighted[weighted.length - 1][0];
}

const pad = (value: number) => String(value).padStart(2, "0");
const dmy = (d: Ymd) => `${pad(d.day)}/${pad(d.month)}/${d.year}`;
const ymdKey = (d: Ymd) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
const weekday = (d: Ymd) =>
  new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
function addDays(d: Ymd, days: number): Ymd {
  const date = new Date(Date.UTC(d.year, d.month - 1, d.day + days));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}
function todayIn(timezone: string): Ymd {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)!.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}
const compare = (a: Ymd, b: Ymd) => ymdKey(a).localeCompare(ymdKey(b));

/** One day of orders as the till's CSV export (the layout of the sample files). */
export function generateSalesDay(
  day: Ymd,
  seedKey: string,
): { csv: string; quantities: Map<string, number> } {
  const random = randomFrom(`${seedKey}:${ymdKey(day)}`);
  const target = ORDERS_BY_WEEKDAY[weekday(day)];
  const orders = Math.max(5, Math.round(target * (0.85 + random() * 0.3)));
  const rows: string[] = ["Order ID,Date,Time,Item,Quantity"];
  const quantities = new Map<string, number>();
  const add = (orderId: string, time: string, item: string, qty: number) => {
    if (qty <= 0) return;
    rows.push(`${orderId},${dmy(day)},${time},${item},${qty}`);
    quantities.set(item, (quantities.get(item) ?? 0) + qty);
  };
  const datePart = `${day.year}${pad(day.month)}${pad(day.day)}`;
  for (let n = 1; n <= orders; n++) {
    const orderId = `T${datePart}-${String(n).padStart(3, "0")}`;
    // Lunch 12:00-14:30, dinner 18:00-22:00; most orders at dinner.
    const lunch = random() < 0.3;
    const minutes = lunch
      ? 12 * 60 + Math.floor(random() * 150)
      : 18 * 60 + Math.floor(random() * 240);
    const time = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    const people = 1 + Math.floor(random() * (lunch ? 2 : 4));
    const takeaway = random() < 0.12;

    const pizzas = new Map<string, number>();
    for (let p = 0; p < people; p++) {
      const pizza = pick(random, PIZZAS);
      pizzas.set(pizza, (pizzas.get(pizza) ?? 0) + 1);
    }
    for (const [pizza, qty] of pizzas) add(orderId, time, pizza, qty);
    let extraMozzarella = 0;
    let extraSalami = 0;
    for (let p = 0; p < people; p++) {
      if (random() < 0.08) extraMozzarella++;
      if (random() < 0.04) extraSalami++;
    }
    add(orderId, time, "Extra mozzarella", extraMozzarella);
    add(orderId, time, "Extra salami", extraSalami);
    if (takeaway) {
      add(orderId, time, "Takeaway box", people);
      continue;
    }
    let cola = 0;
    let beer = 0;
    let glasses = 0;
    for (let p = 0; p < people; p++) {
      const drink = random();
      if (drink < 0.3) cola++;
      else if (drink < 0.6) beer++;
      else if (drink < 0.8) glasses++;
    }
    add(orderId, time, "Cola 33cl", cola);
    add(orderId, time, "Beer 33cl", beer);
    add(orderId, time, "House red glass", glasses);
    if (people >= 3 && random() < 0.35)
      add(orderId, time, "House red bottle", 1);
    // Desserts have no recipe yet: they wait under "Needs recipe".
    if (random() < 0.2)
      add(
        orderId,
        time,
        "Tiramisu",
        1 + Math.floor(random() * Math.min(people, 2)),
      );
    if (random() < 0.08) add(orderId, time, "Panna cotta", 1);
    if (people >= 4 && random() < 0.5) add(orderId, time, "Service charge", 1);
  }
  return { csv: rows.join("\n") + "\n", quantities };
}

/** Raw ingredient use of one day's sales, from the menu's recipes (base units). */
function usageOf(quantities: Map<string, number>): Map<string, Decimal> {
  const usage = new Map<string, Decimal>();
  for (const [item, qty] of quantities) {
    const recipe =
      SEED_MENU.find((menuItem) => menuItem.posName === item)?.recipe ?? {};
    for (const [ingredient, perItem] of Object.entries(recipe)) {
      usage.set(
        ingredient,
        (usage.get(ingredient) ?? new Decimal(0)).plus(
          new Decimal(perItem).times(qty),
        ),
      );
    }
  }
  return usage;
}

// ---------------------------------------------------------------------------

export async function seedTeamHistory(
  db: SeedDb,
  options: TeamHistoryOptions,
): Promise<void> {
  const { locationId, timezone, managerId, staffIds, seedKey } = options;
  const log = options.log ?? (() => {});
  if (staffIds.length < 3)
    throw new Error("The team history needs three staff members");
  const asManager = <T>(fn: (tx: Tx) => Promise<T>) =>
    runAsUser(db, managerId, fn);

  const ingredientRows = await db
    .select({
      id: ingredients.id,
      name: ingredients.name,
      baseUnit: ingredients.baseUnit,
    })
    .from(ingredients)
    .where(eq(ingredients.locationId, locationId));
  const ingredientId = new Map(ingredientRows.map((row) => [row.name, row.id]));
  const id = (name: string) => {
    const found = ingredientId.get(name);
    if (!found) throw new Error(`Team history: unknown ingredient "${name}"`);
    return found;
  };
  const defaultPack = new Map(
    (
      await db
        .select({
          ingredientId: packSizes.ingredientId,
          id: packSizes.id,
          qty: packSizes.qtyInBaseUnit,
        })
        .from(packSizes)
        .where(
          and(
            eq(packSizes.locationId, locationId),
            eq(packSizes.isDefault, true),
          ),
        )
    ).map((row) => [row.ingredientId, row]),
  );

  // 1. Suppliers, each linked to what it delivers.
  const supplierId = new Map<string, string>();
  for (const supplier of SUPPLIERS) {
    const savedId = await asManager(async (tx) => {
      const [existing] = await tx
        .select({ id: suppliers.id })
        .from(suppliers)
        .where(
          and(
            eq(suppliers.locationId, locationId),
            eq(suppliers.name, supplier.values.name),
          ),
        );
      const saved = await saveSupplier(tx, locationId, existing?.id ?? null, {
        ...supplier.values,
      });
      for (const name of supplier.ingredients) {
        await tx
          .update(ingredients)
          .set({ supplierId: saved })
          .where(
            and(
              eq(ingredients.id, id(name)),
              eq(ingredients.locationId, locationId),
            ),
          );
      }
      return saved;
    });
    supplierId.set(supplier.key, savedId);
  }
  log(`Suppliers: ${SUPPLIERS.length}, each linked to what it delivers`);

  // 2. Prep recipes, and the pizzas made with them.
  const prepId = new Map<string, string>();
  for (const prep of [PREP_DOUGH, PREP_SAUCE]) {
    const savedId = await asManager(async (tx) => {
      const [existing] = await tx
        .select({ id: subRecipes.id })
        .from(subRecipes)
        .where(
          and(
            eq(subRecipes.locationId, locationId),
            eq(subRecipes.name, prep.name),
          ),
        );
      return saveSubRecipe(
        tx,
        locationId,
        existing?.id ?? null,
        {
          name: prep.name,
          baseUnit: prep.baseUnit,
          yieldAmount: prep.yield,
          yieldUnit: prep.baseUnit,
          category: prep.category,
        },
        Object.entries(prep.lines).map(([name, amount]) => ({
          ingredientId: id(name),
          subRecipeId: null,
          amount,
          unit: ingredientRows.find((row) => row.name === name)!.baseUnit,
        })),
      );
    });
    prepId.set(prep.name, savedId);
  }
  let pizzasWithPrep = 0;
  for (const item of SEED_MENU) {
    const recipe = item.recipe ?? {};
    if (!recipe["Flour tipo 00"]) continue;
    const lines: {
      ingredientId: string | null;
      subRecipeId: string | null;
      amount: string;
      unit: string;
    }[] = [
      {
        ingredientId: null,
        subRecipeId: prepId.get(PREP_DOUGH.name)!,
        amount: DOUGH_PER_PIZZA,
        unit: "g",
      },
    ];
    for (const [name, amount] of Object.entries(recipe)) {
      if (name === "Flour tipo 00" || name === "Olive oil") continue;
      if (name === "Tomato passata") {
        lines.push({
          ingredientId: null,
          subRecipeId: prepId.get(PREP_SAUCE.name)!,
          amount,
          unit: "ml",
        });
        continue;
      }
      lines.push({
        ingredientId: id(name),
        subRecipeId: null,
        amount,
        unit: ingredientRows.find((row) => row.name === name)!.baseUnit,
      });
    }
    await asManager(async (tx) => {
      const [menuItem] = await tx
        .select({ id: menuItems.id })
        .from(menuItems)
        .where(
          and(
            eq(menuItems.locationId, locationId),
            sql`lower(${menuItems.posName}) = lower(${item.posName})`,
          ),
        );
      await saveRecipe(tx, locationId, managerId, menuItem.id, lines);
    });
    pizzasWithPrep++;
  }
  log(
    `Prep recipes: ${PREP_DOUGH.name} and ${PREP_SAUCE.name}, used by ${pizzasWithPrep} pizzas`,
  );

  // 3. The history itself, once.
  const [done] = await db
    .select({ id: salesImports.id })
    .from(salesImports)
    .where(
      and(
        eq(salesImports.locationId, locationId),
        like(salesImports.fileName, `${HISTORY_FILE_PREFIX}%`),
      ),
    )
    .limit(1);
  if (done) {
    log("History: already there");
    return;
  }

  const today = todayIn(timezone);
  const yesterday = addDays(today, -1);
  const afterSeedDay = addDays(SEED_DAY.date, 1);
  const earliest = addDays(today, -MAX_HISTORY_DAYS);
  let first = compare(afterSeedDay, earliest) > 0 ? afterSeedDay : earliest;
  if (compare(first, yesterday) > 0) first = yesterday;
  const days: Ymd[] = [];
  for (let day = first; compare(day, yesterday) <= 0; day = addDays(day, 1))
    days.push(day);

  const day2File = "scripts/seed/sample-sales-day2.csv";
  const day2 = addDays(SEED_DAY.date, 1);
  const plan = new Map(
    days.map((day) => {
      if (compare(day, day2) === 0) {
        // The second sample file is this day: importing it again on the screen then finds nothing new.
        const quantities = new Map<string, number>();
        const csv = readFileSync(path.resolve(day2File), "utf8");
        for (const line of csv.trim().split(/\r?\n/).slice(1)) {
          const [, , , item, qty] = line.split(",");
          quantities.set(item, (quantities.get(item) ?? 0) + Number(qty));
        }
        return [
          ymdKey(day),
          { csv, quantities, fileName: path.basename(day2File) },
        ];
      }
      const generated = generateSalesDay(day, seedKey);
      return [
        ymdKey(day),
        { ...generated, fileName: `${HISTORY_FILE_PREFIX}${ymdKey(day)}.csv` },
      ];
    }),
  );
  const expectedUse = (day: Ymd): Map<string, Decimal> => {
    const planned = plan.get(ymdKey(day));
    // Past the history (the days after yesterday): an average day for that weekday.
    return usageOf(
      planned?.quantities ??
        generateSalesDay(day, `${seedKey}:forecast`).quantities,
    );
  };

  const at = (day: Ymd, hour: number, minute = 0) =>
    zonedTimeToUtc({ ...day, hour, minute, second: 0 }, timezone);
  const staffAt = (index: number) => staffIds[index % staffIds.length];
  const random = randomFrom(`${seedKey}:events`);
  const lastFriday = [...days]
    .reverse()
    .find((day) => weekday(day) === 5 && compare(day, yesterday) < 0);
  let deliveriesLogged = 0;
  let wasteLogged = 0;
  let countsApproved = 0;

  for (const [index, day] of days.entries()) {
    // Deliveries in the morning: enough to reach the next delivery with the reorder point to spare.
    for (const supplier of SUPPLIERS) {
      if (!(supplier.weekdays as readonly number[]).includes(weekday(day)))
        continue;
      // The greengrocer's last delivery came short: basil and mushrooms end under their reorder point.
      const short =
        supplier.key === "fresh" && compare(day, addDays(yesterday, -4)) >= 0;
      let gap = 1;
      while (
        !(supplier.weekdays as readonly number[]).includes(
          weekday(addDays(day, gap)),
        )
      )
        gap++;
      const deliveredAt = at(day, 9, 30 + (deliveriesLogged % 3) * 10);
      const stock = await asManager((tx) =>
        stockAt(tx, locationId, deliveredAt, supplier.ingredients.map(id)),
      );
      const lines: { ingredientId: string; amount: string; unit: string }[] =
        [];
      for (const name of supplier.ingredients) {
        const seed = SEED_INGREDIENTS.find((item) => item.name === name)!;
        let need = new Decimal(seed.reorderPoint ?? "0")
          .times(short ? 0.4 : 1)
          .minus(stockOf(stock, id(name)));
        for (let ahead = 0; ahead < gap; ahead++)
          need = need.plus(expectedUse(addDays(day, ahead)).get(name) ?? 0);
        const pack = defaultPack.get(id(name));
        if (!pack || need.lte(0)) continue;
        lines.push({
          ingredientId: id(name),
          amount: need.div(pack.qty).ceil().toString(),
          unit: `pack:${pack.id}`,
        });
      }
      if (lines.length === 0) continue;
      const staffId = staffAt(deliveriesLogged);
      if (
        supplier.key === "dairy" &&
        lastFriday &&
        compare(day, lastFriday) === 0
      ) {
        // This one was ordered the day before and received against the order.
        const orderId = await asManager(async (tx) => {
          const created = await createPurchaseOrder(
            tx,
            locationId,
            managerId,
            supplierId.get(supplier.key)!,
            { fromSuggestions: false },
          );
          await savePurchaseOrder(tx, locationId, created, {
            notes: "For the weekend.",
            lines,
          });
          await markPurchaseOrderSent(tx, locationId, managerId, created);
          return created;
        });
        await asManager((tx) =>
          receivePurchaseOrder(tx, locationId, managerId, orderId, {
            clientId: randomUUID(),
            deliveredAt,
            lines,
          }),
        );
        await db
          .update(purchaseOrders)
          .set({
            createdAt: at(addDays(day, -1), 15),
            sentAt: at(addDays(day, -1), 15, 5),
            receivedAt: deliveredAt,
          })
          .where(eq(purchaseOrders.id, orderId));
      } else {
        await runAsUser(db, staffId, (tx) =>
          logDelivery(tx, locationId, staffId, {
            clientId: randomUUID(),
            supplierName: supplier.values.name,
            deliveredAt,
            lines,
          }),
        );
      }
      deliveriesLogged++;
    }

    // The day's sales, imported that night by the manager through the import screen's code.
    const planned = plan.get(ymdKey(day))!;
    const prepared = prepareImport(
      parseCsv(planned.csv),
      { ...SEED_COLUMN_MAP },
      timezone,
    );
    if (prepared.invalidRows.length > 0)
      throw new Error(`Generated sales for ${ymdKey(day)} have invalid rows`);
    await asManager(async (tx) => {
      const preview = await previewImport(tx, locationId, prepared);
      if (preview.orders.new > 0)
        await confirmImport(tx, locationId, managerId, {
          fileName: planned.fileName,
          prepared,
        });
    });
    const importedAt = at(day, 22, 45);
    await db
      .update(salesImports)
      .set({ createdAt: importedAt, confirmedAt: importedAt })
      .where(
        and(
          eq(salesImports.locationId, locationId),
          eq(salesImports.fileName, planned.fileName),
        ),
      );

    // Some waste most evenings, by whoever was on shift.
    if (random() < 0.55) {
      const [name, reason, amount, note] = pick<
        [
          string,
          "expired" | "dropped" | "burnt" | "other",
          string,
          string | null,
        ]
      >(random, [
        [
          [
            "Basil",
            "expired",
            String(20 + Math.floor(random() * 40)),
            "Wilted",
          ],
          3,
        ],
        [
          [
            "Mushrooms",
            "expired",
            String(150 + Math.floor(random() * 300)),
            null,
          ],
          3,
        ],
        [
          [
            "Mozzarella",
            "dropped",
            String(200 + Math.floor(random() * 300)),
            "Dropped tray",
          ],
          2,
        ],
        [["Mozzarella", "burnt", "120", "Burnt Margherita"], 3],
        [
          [
            "Cooked ham",
            "expired",
            String(100 + Math.floor(random() * 200)),
            null,
          ],
          1,
        ],
        [["House red wine", "other", "750", "Corked bottle"], 1],
        [
          [
            "Fontina",
            "expired",
            String(100 + Math.floor(random() * 150)),
            "Mould",
          ],
          1,
        ],
      ]);
      // After the short delivery there is too little basil and mushrooms left to throw any away.
      const lowAtTheEnd =
        (name === "Basil" || name === "Mushrooms") &&
        compare(day, addDays(yesterday, -4)) >= 0;
      const staffId = staffAt(index + 1);
      if (!lowAtTheEnd)
        await runAsUser(db, staffId, (tx) =>
          logWaste(tx, locationId, staffId, {
            clientId: randomUUID(),
            ingredientId: id(name),
            amount,
            unit: ingredientRows.find((row) => row.name === name)!.baseUnit,
            reason,
            note,
            occurredAt: at(day, 21, 10 + Math.floor(random() * 40)),
          }),
        );
      if (!lowAtTheEnd) wasteLogged++;
    }

    // The weekly count on Sunday night (approved by the manager), and yesterday's (waiting for approval).
    const isYesterday = compare(day, yesterday) === 0;
    if (weekday(day) === 0 || isYesterday) {
      const countTime = at(day, 23, 15);
      const counter = isYesterday ? staffIds[1] : staffAt(countsApproved);
      const sessionId = await runAsUser(db, counter, async (tx) => {
        const expected = await stockAt(tx, locationId, countTime);
        const session = await startCount(tx, locationId, counter, randomUUID());
        await saveCountEntries(
          tx,
          locationId,
          counter,
          session,
          SEED_INGREDIENTS.map((item) => {
            const theoretical = new Decimal(stockOf(expected, id(item.name)));
            // Where the money goes: cheese, wine and salami go missing; the rest is close.
            const share =
              item.name === "Mozzarella"
                ? 0.03 + random() * 0.05
                : item.name === "House red wine"
                  ? 0.02 + random() * 0.05
                  : item.name === "Spicy salami" || item.name === "Parmesan"
                    ? random() * 0.04
                    : random() < 0.6
                      ? 0
                      : (random() - 0.5) * 0.02;

            let counted = theoretical
              .times(1 - share)
              .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
            if (counted.isNegative()) counted = new Decimal(0);
            return {
              ingredientId: id(item.name),
              amount: counted.toFixed(),
              unit: item.baseUnit,
            };
          }),
        );
        await submitCount(tx, locationId, counter, session, countTime);
        return session;
      });
      await db
        .update(countSessions)
        .set({ startedAt: at(day, 22, 40) })
        .where(eq(countSessions.id, sessionId));
      if (!isYesterday) {
        await asManager((tx) =>
          approveCount(tx, locationId, managerId, sessionId),
        );
        countsApproved++;
      }
    }
  }
  log(
    `History: ${days.length} days of sales (${ymdKey(days[0])} to ${ymdKey(yesterday)}), ${deliveriesLogged} deliveries, ` +
      `${wasteLogged} waste entries, ${countsApproved} approved weekly counts, yesterday's count waiting for approval`,
  );

  // 4. An order sent to the dry goods supplier, not delivered yet.
  await asManager(async (tx) => {
    const created = await createPurchaseOrder(
      tx,
      locationId,
      managerId,
      supplierId.get("dry")!,
      { fromSuggestions: false },
    );
    await savePurchaseOrder(tx, locationId, created, {
      notes: null,
      lines: [
        {
          ingredientId: id("Flour tipo 00"),
          amount: "2",
          unit: `pack:${defaultPack.get(id("Flour tipo 00"))!.id}`,
        },
        {
          ingredientId: id("Tomato passata"),
          amount: "1",
          unit: `pack:${defaultPack.get(id("Tomato passata"))!.id}`,
        },
        {
          ingredientId: id("Pizza box"),
          amount: "1",
          unit: `pack:${defaultPack.get(id("Pizza box"))!.id}`,
        },
      ],
    });
    await markPurchaseOrderSent(tx, locationId, managerId, created);
  });
  log(
    "Orders: one received last Friday (dairy), one sent and waiting (dry goods)",
  );

  // 5. A count in progress: the third staff member has started on the walk-in fridge.
  const counter = staffIds[2];
  await runAsUser(db, counter, async (tx) => {
    const now = await stockAt(tx, locationId, new Date());
    const session = await startCount(tx, locationId, counter, randomUUID());
    const fridge = SEED_INGREDIENTS.filter(
      (item) => item.storageArea === "Walk-in fridge",
    ).slice(0, 3);
    await saveCountEntries(
      tx,
      locationId,
      counter,
      session,
      fridge.map((item) => ({
        ingredientId: id(item.name),
        amount: new Decimal(stockOf(now, id(item.name)))
          .toDecimalPlaces(0)
          .toFixed(),
        unit: item.baseUnit,
      })),
    );
  });
  log("Count in progress: three walk-in fridge items counted so far");
}

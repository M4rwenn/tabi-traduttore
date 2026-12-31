import type { Dish, PhotoResult, TextBlock } from "./types";

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").slice(0, 24);
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value));
}

const KINDS = new Set(["menu", "product", "pharmacy", "receipt", "omikuji", "culture", "sign", "ticket", "other"]);

export function normalizePhoto(raw: Record<string, unknown>): PhotoResult {
  const kindRaw = asString(raw.kind, "other");
  const kind = (KINDS.has(kindRaw) ? kindRaw : "other") as PhotoResult["kind"];
  const dishes: Dish[] = Array.isArray(raw.dishes)
    ? raw.dishes.slice(0, 40).map((item, index) => {
        const dish = (item ?? {}) as Record<string, unknown>;
        return {
          id: asString(dish.id, `dish-${index + 1}`),
          nameJa: asString(dish.nameJa),
          nameIt: asString(dish.nameIt, "Piatto"),
          romaji: asString(dish.romaji),
          explanation: asString(dish.explanation),
          ingredients: asStringArray(dish.ingredients),
          allergens: asStringArray(dish.allergens),
          price: typeof dish.price === "string" ? dish.price : null,
          spice: Math.min(3, Math.max(0, Math.round(asNumber(dish.spice, 0)))),
          calories: typeof dish.calories === "string" ? dish.calories : null,
          vegetarian: typeof dish.vegetarian === "boolean" ? dish.vegetarian : null,
          imageQuery: asString(dish.imageQuery, asString(dish.nameIt, "Japanese food")),
        };
      })
    : [];

  const blocks: TextBlock[] = Array.isArray(raw.blocks)
    ? raw.blocks.slice(0, 40).map((item) => {
        const block = (item ?? {}) as Record<string, unknown>;
        return {
          original: asString(block.original),
          translation: asString(block.translation),
          x: clamp(asNumber(block.x, 4)),
          y: clamp(asNumber(block.y, 4)),
          w: clamp(asNumber(block.w, 40)),
          h: clamp(asNumber(block.h, 8)),
        };
      })
    : [];

  const productRaw = raw.product && typeof raw.product === "object" ? (raw.product as Record<string, unknown>) : null;
  const receiptRaw = raw.receipt && typeof raw.receipt === "object" ? (raw.receipt as Record<string, unknown>) : null;
  const cultureRaw = raw.culture && typeof raw.culture === "object" ? (raw.culture as Record<string, unknown>) : null;

  return {
    kind,
    title: asString(raw.title, "Traduzione"),
    summary: asString(raw.summary),
    originalText: asString(raw.originalText),
    translation: asString(raw.translation),
    romaji: asString(raw.romaji),
    blocks,
    dishes,
    product: productRaw
      ? {
          name: asString(productRaw.name),
          whatItIs: asString(productRaw.whatItIs),
          howToUse: asString(productRaw.howToUse),
          ingredients: asStringArray(productRaw.ingredients),
          allergens: asStringArray(productRaw.allergens),
          warnings: asStringArray(productRaw.warnings),
          dosage: asString(productRaw.dosage),
          nutriScore: typeof productRaw.nutriScore === "string" ? productRaw.nutriScore : null,
          nutriReason: asString(productRaw.nutriReason),
        }
      : null,
    receipt: receiptRaw
      ? {
          merchant: asString(receiptRaw.merchant),
          date: asString(receiptRaw.date),
          currency: asString(receiptRaw.currency, "JPY"),
          items: Array.isArray(receiptRaw.items)
            ? receiptRaw.items.slice(0, 60).map((item) => {
                const row = (item ?? {}) as Record<string, unknown>;
                return {
                  nameJa: asString(row.nameJa),
                  nameIt: asString(row.nameIt),
                  quantity: asString(row.quantity, "1"),
                  price: asString(row.price),
                };
              })
            : [],
          subtotal: typeof receiptRaw.subtotal === "string" ? receiptRaw.subtotal : null,
          tax: typeof receiptRaw.tax === "string" ? receiptRaw.tax : null,
          total: typeof receiptRaw.total === "string" ? receiptRaw.total : null,
          notes: asString(receiptRaw.notes),
        }
      : null,
    culture: cultureRaw
      ? {
          meaning: asString(cultureRaw.meaning),
          background: asString(cultureRaw.background),
          howToRead: asString(cultureRaw.howToRead),
          etiquette: asString(cultureRaw.etiquette),
        }
      : null,
    contextCards: Array.isArray(raw.contextCards)
      ? raw.contextCards.slice(0, 12).map((item) => {
          const card = (item ?? {}) as Record<string, unknown>;
          return { term: asString(card.term), explanation: asString(card.explanation) };
        })
      : [],
  };
}

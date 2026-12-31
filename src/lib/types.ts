export type Dish = {
  id: string;
  nameJa: string;
  nameIt: string;
  romaji: string;
  explanation: string;
  ingredients: string[];
  allergens: string[];
  price: string | null;
  spice: number;
  calories: string | null;
  vegetarian: boolean | null;
  imageQuery: string;
};

export type TextBlock = {
  original: string;
  translation: string;
  x: number;
  y: number;
  w: number;
  h: number;
  price?: boolean;
  vertical?: boolean;
};

export type PhotoResult = {
  kind: "menu" | "product" | "pharmacy" | "receipt" | "omikuji" | "culture" | "sign" | "ticket" | "other";
  title: string;
  summary: string;
  originalText: string;
  translation: string;
  romaji: string;
  blocks: TextBlock[];
  dishes: Dish[];
  product: {
    name: string;
    whatItIs: string;
    howToUse: string;
    ingredients: string[];
    allergens: string[];
    warnings: string[];
    dosage: string;
    nutriScore: string | null;
    nutriReason: string;
  } | null;
  receipt: {
    merchant: string;
    date: string;
    currency: string;
    items: { nameJa: string; nameIt: string; quantity: string; price: string }[];
    subtotal: string | null;
    tax: string | null;
    total: string | null;
    notes: string;
  } | null;
  culture: {
    meaning: string;
    background: string;
    howToRead: string;
    etiquette: string;
  } | null;
  contextCards: { term: string; explanation: string }[];
  sample?: boolean;
};

export type HistoryItem = {
  id: string;
  createdAt: number;
  kind: "foto" | "voce" | "testo" | "frase";
  title: string;
  original: string;
  translation: string;
  favorite: boolean;
  photo?: string;
  result?: PhotoResult;
  expenseTotal?: string;
};

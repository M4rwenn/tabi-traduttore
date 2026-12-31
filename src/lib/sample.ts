import type { PhotoResult } from "./types";

export const SAMPLE_MENU: PhotoResult = {
  kind: "menu",
  title: "Menu di esempio",
  summary:
    "Esempio di un menu giapponese. Quando la chiave del servizio di traduzione è impostata, qui compare la lettura della tua foto.",
  originalText: "醤油ラーメン 980円\n餃子 480円\n鶏の唐揚げ 680円",
  translation: "Ramen alla salsa di soia 980 yen\nRavioli 480 yen\nPollo fritto 680 yen",
  romaji: "Shōyu rāmen / Gyōza / Tori no karaage",
  blocks: [
    { original: "醤油ラーメン", translation: "Ramen alla soia", x: 8, y: 18, w: 54, h: 10 },
    { original: "餃子", translation: "Ravioli", x: 8, y: 40, w: 36, h: 10 },
    { original: "鶏の唐揚げ", translation: "Pollo fritto", x: 8, y: 62, w: 50, h: 10 },
  ],
  dishes: [
    {
      id: "d1",
      nameJa: "醤油ラーメン",
      nameIt: "Ramen alla salsa di soia",
      romaji: "Shōyu rāmen",
      explanation: "Zuppa di noodle in brodo chiaro condito con salsa di soia. Di solito ha maiale, uovo e cipollotto.",
      ingredients: ["noodle di frumento", "brodo", "salsa di soia", "maiale", "uovo", "cipollotto"],
      allergens: ["glutine", "soia", "uova"],
      price: "¥980",
      spice: 0,
      calories: "circa 500 kcal",
      vegetarian: false,
      imageQuery: "shoyu ramen",
    },
    {
      id: "d2",
      nameJa: "餃子",
      nameIt: "Ravioli giapponesi",
      romaji: "Gyōza",
      explanation: "Ravioli ripieni di maiale e verdure, scottati in padella. Si mangiano con salsa di soia e aceto.",
      ingredients: ["sfoglia di frumento", "maiale", "cavolo", "aglio", "zenzero"],
      allergens: ["glutine", "soia"],
      price: "¥480",
      spice: 0,
      calories: "circa 300 kcal",
      vegetarian: false,
      imageQuery: "gyoza Japanese dumplings",
    },
    {
      id: "d3",
      nameJa: "鶏の唐揚げ",
      nameIt: "Pollo fritto alla giapponese",
      romaji: "Tori no karaage",
      explanation: "Bocconcini di pollo marinati nella soia e fritti. Croccanti fuori e morbidi dentro.",
      ingredients: ["pollo", "salsa di soia", "zenzero", "aglio", "fecola"],
      allergens: ["soia"],
      price: "¥680",
      spice: 0,
      calories: "circa 450 kcal",
      vegetarian: false,
      imageQuery: "karaage",
    },
  ],
  product: null,
  receipt: null,
  culture: null,
  contextCards: [
    {
      term: "円",
      explanation: "È lo yen, la moneta giapponese. Il prezzo sul menu di solito include già il servizio.",
    },
  ],
  sample: true,
};

export function sampleTranslation(text: string, targetName: string): { translation: string; romaji: string; notes: string } {
  return {
    translation: `[Esempio] Traduzione in ${targetName} di: ${text}`,
    romaji: "",
    notes: "Dati di esempio: la chiave del servizio di traduzione non è ancora impostata.",
  };
}

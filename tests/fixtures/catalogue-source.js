// The supplied price lists (USD) — the reference the database is verified against.
// Read-only reference data: nothing in the app writes these values to the database.
const entries = (subtype, unit, pairs) => pairs.map(([length, price]) => ({ subtype, unit, length, price }));
const byLength = (lengths, prices) => lengths.map((l, i) => [String(l), prices[i]]);

export const SOURCE = [
  {
    slug: "single-drawn-hair",
    name: "Single Drawn Hair",
    prices: [
      ...entries("Straight & Wavy", "100g_piece", byLength([10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32], [40, 45, 50, 65, 75, 80, 88, 98, 120, 140, 150, 160])),
      ...entries("Curly", "100g_piece", byLength([10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32], [50, 58, 65, 72, 80, 92, 98, 120, 135, 150, 160, 170])),
    ],
  },
  {
    slug: "raw-double-drawn-hair",
    name: "Raw Double Drawn Hair",
    prices: [
      ...entries("Straight", "kg", byLength([8, 10, 12, 14, 16, 18, 20, 22, 24], [300, 400, 500, 650, 750, 900, 1050, 1100, 1300])),
      ...entries("Curly (Wavy & Curly)", "kg", byLength([8, 10, 12, 14, 16, 18, 20, 22, 24], [350, 500, 600, 700, 900, 1150, 1300, 1400, 1500])),
      // Double Drawn Hair price list (per bundle) — added with docs/sql/002_add_double_drawn_bundle_prices.sql
      ...entries("Straight", "bundle", byLength([8, 10, 12, 14, 16, 18, 20, 22, 24], [30, 40, 50, 65, 75, 90, 105, 110, 130])),
      ...entries("Curly (Wavy & Curly)", "bundle", byLength([8, 10, 12, 14, 16, 18, 20, 22, 24], [35, 50, 60, 70, 90, 115, 130, 140, 150])),
    ],
  },
  {
    slug: "blonde-613-wefted-hair",
    name: "Blonde 613 Wefted Hair",
    prices: entries("Standard", "bundle", byLength([16, 18, 20, 22, 24, 26, 28, 30, 32], [70, 80, 88, 95, 105, 120, 130, 140, 150])),
  },
  {
    slug: "blonde-613-bulk-hair",
    name: "Blonde 613 Bulk Hair",
    prices: entries("Standard", "kg", [["15-18", 800], ["19-22", 950], ["23-26", 1200], ["27-32", 1500]]),
  },
  {
    slug: "closure-double-drawn-hair",
    name: "Closure Double Drawn Hair",
    prices: [
      ...entries("4x4 Closure", "piece", byLength([8, 10, 12, 14, 16, 18, 20, 22, 24], [40, 50, 60, 65, 70, 80, 90, 95, 100])),
      ...entries("5x5 Closure", "piece", byLength([8, 10, 12, 14, 16, 18, 20, 22, 24], [45, 55, 65, 70, 75, 85, 95, 100, 105])),
      ...entries("HD Closure", "piece", byLength([8, 10, 12, 14, 16, 18, 20, 22, 24], [50, 60, 70, 75, 80, 90, 100, 110, 120])),
    ],
  },
  {
    slug: "frontal-double-drawn-hair",
    name: "13x6 Frontal Double Drawn Hair",
    prices: [
      ...entries("HD Frontal", "piece", byLength([10, 12, 14, 16, 18, 20, 22, 24], [115, 125, 140, 155, 175, 185, 195, 205])),
      ...entries("Normal Frontal", "piece", byLength([10, 12, 14, 16, 18, 20, 22, 24], [85, 95, 110, 125, 145, 155, 165, 175])),
    ],
  },
  {
    slug: "second-quality-double-drawn-hair",
    name: "Second Quality Double Drawn Hair",
    prices: entries("Straight & Baby Curly", "bundle", byLength([8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28], [250, 300, 400, 500, 600, 700, 800, 900, 1200, 1300, 1500])),
  },
];

export const SOURCE_TOTAL = SOURCE.reduce((n, c) => n + c.prices.length, 0); // 127

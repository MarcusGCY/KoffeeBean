import {
  launchConfigSchema,
  type DraftPush,
  type LaunchConfig,
  type LaunchSignalMeta,
} from "./launch";

/**
 * Signal 131 package for PL-80053 (Melatonin-free Sleep Gummies, 30 Gummies), kept in the repo.
 * Evergreen Nutrition / Pelita ERP row 12. First ranging of this SKU.
 * Redis can override it. Regular shelf price only: no promo, member price or targeted offer, and no push draft.
 * The packshot at /images/pelita/PL-80053.png is illustrative Pelita Wellness packaging, not Evergreen supplier photography.
 * The pack carries no flavour, milligram strength, or health claims.
 */

/** Ops-only handoff identity. Shoppers never see it. */
export const PL80053_SIGNAL: LaunchSignalMeta = {
  id: 131,
  label: "Signal 131",
  handoff: "automated DFI Operation Team handoff",
  supplier: "Evergreen Nutrition",
  erp: "Pelita ERP",
  erpRow: 12,
};

/** Ops-only ranging, in units. Shoppers only see the three ranged store pills. */
export const PL80053_RANGING = {
  "ridge-pharmacy": 4,
  "harbour-mart": 3,
  "eastlink-grocery": 3,
  "dc-reserve": 2,
  "pelita-sg": 0,
  "northshore-wellness": 0,
  online: 0,
} as const;

/** Ops-only. The 2 reserve units sit at the DFI Singapore DC in Jurong, not on any store shelf. */
export const PL80053_DC_RESERVE = {
  units: 2,
  location: "DFI Singapore DC / Jurong",
} as const;

/** Ops-only. On-shelf window 4–7 Dec 2026 SGT; DC stock by 3 Dec 2026. */
export const PL80053_ON_SHELF_NOTE = "On-shelf 4–7 Dec 2026 SGT; DC by 3 Dec 2026.";

/** Ops-only economics in cents, at the approved shelf price only. */
export const PL80053_ECONOMICS = {
  gstPct: 9,
  unitCostExGstCents: 1087,
  unitCostInclGstCents: 1185,
  regular: { inclGstCents: 1890, exGstCents: 1734, gpCents: 647, gpPct: 37.3 },
} as const;

const GO_LIVE_AT = "2026-12-04T09:00:00+08:00";

const config = launchConfigSchema.parse({
  sku: "PL-80053",
  title: "Melatonin-free Sleep Gummies, 30 Gummies",
  subtitle: "Melatonin-free sleep gummies from Evergreen Nutrition. 30 gummies.",
  longCopy:
    "Melatonin-free sleep gummies. 30 gummies. Now at Ridge Pharmacy, Harbour Mart and Eastlink Grocery.",
  bullets: ["30 gummies", "Take as directed on the label"],
  size: "30 Gummies",
  category: "Wellness",
  supplier: "Evergreen Nutrition",
  imageUrl: "/images/pelita/PL-80053.png",
  shelfPriceCents: 1890,
  stores: [
    "Ridge Pharmacy · 4 units",
    "Harbour Mart · 3 units",
    "Eastlink Grocery · 3 units",
  ],
  goLiveAt: GO_LIVE_AT,
  status: "scheduled",
});

const PRICE_NOTE =
  "S$18.90 incl. 9% GST (S$17.34 ex GST). Regular shelf price, no promotion.";

function clone(value: LaunchConfig): LaunchConfig {
  return structuredClone(value);
}

export function builtinLaunches(): LaunchConfig[] {
  return [clone(config)];
}

export function builtinLaunch(sku: string): LaunchConfig | null {
  return sku === config.sku ? clone(config) : null;
}

/** True for this package, including after Go live now flips the status. */
export function isApprovedPl80053(value: LaunchConfig): boolean {
  return (
    value.sku === config.sku &&
    value.title === config.title &&
    value.shelfPriceCents === config.shelfPriceCents &&
    value.goLiveAt === config.goLiveAt
  );
}

export function packagePriceNote(value: LaunchConfig): string | null {
  return isApprovedPl80053(value) ? PRICE_NOTE : null;
}

export function scheduleExtras(value: LaunchConfig): {
  draftPush: DraftPush | null;
  priceNote: string | null;
  signal: LaunchSignalMeta | null;
} {
  if (!isApprovedPl80053(value))
    return { draftPush: null, priceNote: null, signal: null };
  return { draftPush: null, priceNote: PRICE_NOTE, signal: PL80053_SIGNAL };
}

import {
  launchConfigSchema,
  type DraftPush,
  type LaunchConfig,
  type LaunchSignalMeta,
} from "./launch";

/**
 * Signal 111 package for PL-20084 (Vitamin B Complex, 90 Tablets), kept in the repo.
 * Automated DFI Operation Team handoff. Evergreen Nutrition / Pelita ERP row 7.
 * Redis can override it. Regular shelf price only: no promo, member price or targeted offer, and no push draft.
 * The packshot at /images/pelita/PL-20084.png is illustrative Pelita Wellness packaging, not supplier photography.
 */

/** Ops-only handoff identity. Shoppers never see it. */
export const PL20084_SIGNAL: LaunchSignalMeta = {
  id: 111,
  label: "Signal 111",
  handoff: "automated DFI Operation Team handoff",
  supplier: "Evergreen Nutrition",
  erp: "Pelita ERP",
  erpRow: 7,
};

/** Ops-only ranging, in units. Shoppers only see the Eastlink Grocery pill. */
export const PL20084_RANGING = {
  "eastlink-grocery": 10,
  "dc-reserve": 2,
  "harbour-mart": 0,
  "ridge-pharmacy": 0,
  "pelita-sg": 0,
  "northshore-wellness": 0,
  online: 0,
} as const;

/** Ops-only. The 2 reserve units sit at the DFI Singapore DC in Jurong, not on any store shelf. */
export const PL20084_DC_RESERVE = {
  units: 2,
  location: "DFI Singapore DC / Jurong",
} as const;

/** Ops-only economics in cents, at the approved shelf price only. */
export const PL20084_ECONOMICS = {
  gstPct: 9,
  unitCostExGstCents: 950,
  unitCostInclGstCents: 1036,
  regular: { inclGstCents: 1650, exGstCents: 1514, gpCents: 564, gpPct: 37.2 },
} as const;

const GO_LIVE_AT = "2026-12-04T09:00:00+08:00";

const config = launchConfigSchema.parse({
  sku: "PL-20084",
  title: "Vitamin B Complex, 90 Tablets",
  subtitle:
    "A daily vitamin B complex from Evergreen Nutrition. 90 tablets per bottle.",
  longCopy: "Vitamin B Complex in a 90-tablet bottle. Now at Eastlink Grocery.",
  bullets: ["90 tablets per bottle", "Take as directed on the label"],
  size: "90 Tablets",
  category: "Vitamins & Supplements",
  supplier: "Evergreen Nutrition",
  imageUrl: "/images/pelita/PL-20084.png",
  shelfPriceCents: 1650,
  stores: ["Eastlink Grocery · 10 units"],
  goLiveAt: GO_LIVE_AT,
  status: "scheduled",
});

const PRICE_NOTE =
  "S$16.50 incl. 9% GST (S$15.14 ex GST). Regular shelf price, no promotion.";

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
export function isApprovedPl20084(value: LaunchConfig): boolean {
  return (
    value.sku === config.sku &&
    value.title === config.title &&
    value.shelfPriceCents === config.shelfPriceCents &&
    value.goLiveAt === config.goLiveAt
  );
}

export function packagePriceNote(value: LaunchConfig): string | null {
  return isApprovedPl20084(value) ? PRICE_NOTE : null;
}

export function scheduleExtras(value: LaunchConfig): {
  draftPush: DraftPush | null;
  priceNote: string | null;
  signal: LaunchSignalMeta | null;
} {
  if (!isApprovedPl20084(value))
    return { draftPush: null, priceNote: null, signal: null };
  return { draftPush: null, priceNote: PRICE_NOTE, signal: PL20084_SIGNAL };
}

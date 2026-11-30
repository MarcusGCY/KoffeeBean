import {
  launchConfigSchema,
  type DraftPush,
  type LaunchConfig,
  type LaunchSignalMeta,
} from "./launch";

/**
 * Signal 115 package for PL-80041 (Collagen Peptides Powder, 300 g), kept in the repo.
 * Automated DFI Operation Team handoff. Calmleaf Wellness / Pelita ERP row 8.
 * Redis can override it. Regular shelf price only: no promo, member price or targeted offer, and no push draft.
 * The packshot at /images/pelita/PL-80041.png is an illustrative Pelita Wellness pouch, not Calmleaf supplier photography.
 */

/** Ops-only handoff identity. Shoppers never see it. */
export const PL80041_SIGNAL: LaunchSignalMeta = {
  id: 115,
  label: "Signal 115",
  handoff: "automated DFI Operation Team handoff",
  supplier: "Calmleaf Wellness",
  erp: "Pelita ERP",
  erpRow: 8,
};

/** Ops-only ranging, in units. Shoppers only see the Harbour Mart, Ridge Pharmacy and Eastlink Grocery pills. */
export const PL80041_RANGING = {
  "harbour-mart": 4,
  "ridge-pharmacy": 3,
  "eastlink-grocery": 3,
  "dc-reserve": 2,
  "pelita-sg": 0,
  "northshore-wellness": 0,
  online: 0,
} as const;

/** Ops-only. The 2 reserve units sit at the DFI Singapore DC in Jurong, not on any store shelf. */
export const PL80041_DC_RESERVE = {
  units: 2,
  location: "DFI Singapore DC / Jurong",
} as const;

/** Ops-only economics in cents, at the approved shelf price only. */
export const PL80041_ECONOMICS = {
  gstPct: 9,
  unitCostExGstCents: 2455,
  unitCostInclGstCents: 2676,
  regular: { inclGstCents: 4290, exGstCents: 3936, gpCents: 1481, gpPct: 37.6 },
} as const;

const GO_LIVE_AT = "2026-12-04T09:00:00+08:00";

const config = launchConfigSchema.parse({
  sku: "PL-80041",
  title: "Collagen Peptides Powder, 300 g",
  subtitle:
    "Collagen peptides powder from Calmleaf Wellness. 300 g per pouch.",
  longCopy:
    "Collagen Peptides powder in a 300 g pouch. Now at Harbour Mart, Ridge Pharmacy and Eastlink Grocery.",
  bullets: ["300 g per pouch", "Take as directed on the label"],
  size: "300 g",
  category: "Wellness",
  supplier: "Calmleaf Wellness",
  imageUrl: "/images/pelita/PL-80041.png",
  shelfPriceCents: 4290,
  stores: [
    "Harbour Mart · 4 units",
    "Ridge Pharmacy · 3 units",
    "Eastlink Grocery · 3 units",
  ],
  goLiveAt: GO_LIVE_AT,
  status: "scheduled",
});

const PRICE_NOTE =
  "S$42.90 incl. 9% GST (S$39.36 ex GST). Regular shelf price, no promotion.";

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
export function isApprovedPl80041(value: LaunchConfig): boolean {
  return (
    value.sku === config.sku &&
    value.title === config.title &&
    value.shelfPriceCents === config.shelfPriceCents &&
    value.goLiveAt === config.goLiveAt
  );
}

export function packagePriceNote(value: LaunchConfig): string | null {
  return isApprovedPl80041(value) ? PRICE_NOTE : null;
}

export function scheduleExtras(value: LaunchConfig): {
  draftPush: DraftPush | null;
  priceNote: string | null;
  signal: LaunchSignalMeta | null;
} {
  if (!isApprovedPl80041(value))
    return { draftPush: null, priceNote: null, signal: null };
  return { draftPush: null, priceNote: PRICE_NOTE, signal: PL80041_SIGNAL };
}

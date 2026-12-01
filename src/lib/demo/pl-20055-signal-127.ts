import type { AdditiveAllocation, LaunchConfig, LaunchSignalMeta } from "./launch";
import { builtinLaunch, isApprovedPl20055 } from "./pl-20055-package";

/**
 * Ops-only Signal 127 / Pelita ERP row 11: a further additional 12-unit trial allocation for PL-20055.
 * It is additive to the locked Signal 101 / ERP row 5 package and is not a first ranging or a replacement
 * of Signal 101 or Signal 119. It is not a LaunchConfig (launch storage is one config per SKU), so it
 * never reaches the PDP, the shelf, or Redis.
 */

export const PL20055_SIGNAL_127 = {
  id: 127,
  label: "Signal 127",
  handoff: "automated DFI Operation Team handoff",
  supplier: "Evergreen Nutrition",
  erp: "Pelita ERP",
  erpRow: 11,
} as const satisfies LaunchSignalMeta;

export const PL20055_SIGNAL_127_NOTE =
  "Further additional 12-unit trial, additive to the locked Signal 101 / ERP row 5 package. Not a first ranging and not a replacement of Signal 101 or Signal 119.";

export const PL20055_SIGNAL_127_WINDOW = "On-shelf 4–7 Dec 2026 SGT. DC by 3 Dec 2026. Signal 101 go-live is unchanged.";

/** Units added by Signal 127 only. `store` is the label prefix used by the Signal 101 lock. */
export const PL20055_SIGNAL_127_ADDS = [
  { key: "ridge-pharmacy", store: "Ridge Pharmacy", addUnits: 6 },
  { key: "harbour-mart", store: "Harbour Mart", addUnits: 2 },
  { key: "eastlink-grocery", store: "Eastlink Grocery", addUnits: 2 },
  { key: "dc-reserve", store: "DC reserve", location: "DFI Singapore DC / Jurong", addUnits: 2 },
  { key: "pelita-sg", store: "Pelita Singapore", addUnits: 0 },
  { key: "northshore-wellness", store: "Northshore Wellness", addUnits: 0 },
  { key: "online", store: "Online", addUnits: 0 },
] as const;

/** Cost S$17.00 ex GST. Shelf S$32.90 incl. 9% GST = S$30.18 ex GST, GP S$13.18, 43.7%. No launch promo on this add. */
export const PL20055_SIGNAL_127_ECONOMICS = {
  costExGstCents: 1700,
  shelfInclGstCents: 3290,
  shelfExGstCents: 3018,
  gpCents: 1318,
  gpPct: 43.7,
  promo: null,
} as const;

function lockUnits(stores: readonly string[], store: string): number {
  const line = stores.find((entry) => entry.startsWith(`${store} · `));
  const units = line ? /(\d+) units?$/.exec(line)?.[1] : undefined;
  return units === undefined ? 0 : Number(units);
}

/**
 * The additive block for an approved Signal 101 PL-20055 row, else null.
 * lockUnits come only from the Signal 101 store lines, never from lock plus another signal.
 * A Redis-overridden config whose stores differ from the Signal 101 lock never shows it.
 */
export function signal127Allocation(value: LaunchConfig): AdditiveAllocation | null {
  if (!isApprovedPl20055(value)) return null;
  const lock = builtinLaunch("PL-20055");
  const lockStores = lock?.stores;
  if (!lockStores || JSON.stringify(value.stores) !== JSON.stringify(lockStores)) return null;
  return {
    signal: PL20055_SIGNAL_127,
    note: PL20055_SIGNAL_127_NOTE,
    window: PL20055_SIGNAL_127_WINDOW,
    lines: PL20055_SIGNAL_127_ADDS.map((add) => {
      const locked = lockUnits(lockStores, add.store);
      return {
        key: add.key,
        store: add.store,
        location: "location" in add ? add.location : null,
        addUnits: add.addUnits,
        lockUnits: locked,
        totalUnits: locked + add.addUnits,
      };
    }),
    economics: PL20055_SIGNAL_127_ECONOMICS,
  };
}

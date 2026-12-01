import type { AdditiveAllocation, DraftPush, LaunchConfig, LaunchSignalMeta } from "./launch";
import * as pl20055 from "./pl-20055-package";
import { signal119Allocation } from "./pl-20055-signal-119";
import * as pl20068 from "./pl-20068-package";
import * as pl20071 from "./pl-20071-package";
import * as pl20084 from "./pl-20084-package";
import * as pl80041 from "./pl-80041-package";
import * as pl80053 from "./pl-80053-package";

/** Every approved built-in launch package. Redis can override any of them. */

export function builtinLaunches(): LaunchConfig[] {
  return [
    ...pl20055.builtinLaunches(),
    ...pl20068.builtinLaunches(),
    ...pl20084.builtinLaunches(),
    ...pl80041.builtinLaunches(),
    ...pl20071.builtinLaunches(),
    ...pl80053.builtinLaunches(),
  ];
}

export function builtinLaunch(sku: string): LaunchConfig | null {
  return (
    pl20055.builtinLaunch(sku) ??
    pl20068.builtinLaunch(sku) ??
    pl20084.builtinLaunch(sku) ??
    pl80041.builtinLaunch(sku) ??
    pl20071.builtinLaunch(sku) ??
    pl80053.builtinLaunch(sku)
  );
}

/** True for an approved package, including after Go live now flips the status. */
export function isApprovedPackage(value: LaunchConfig): boolean {
  return (
    pl20055.isApprovedPl20055(value) ||
    pl20068.isApprovedPl20068(value) ||
    pl20084.isApprovedPl20084(value) ||
    pl80041.isApprovedPl80041(value) ||
    pl20071.isApprovedPl20071(value) ||
    pl80053.isApprovedPl80053(value)
  );
}

export function packagePriceNote(value: LaunchConfig): string | null {
  return (
    pl20055.packagePriceNote(value) ??
    pl20068.packagePriceNote(value) ??
    pl20084.packagePriceNote(value) ??
    pl80041.packagePriceNote(value) ??
    pl20071.packagePriceNote(value) ??
    pl80053.packagePriceNote(value)
  );
}

export function scheduleExtras(value: LaunchConfig): {
  draftPush: DraftPush | null;
  priceNote: string | null;
  signal: LaunchSignalMeta | null;
  allocationAdd?: AdditiveAllocation | null;
} {
  if (pl20055.isApprovedPl20055(value)) return { ...pl20055.scheduleExtras(value), allocationAdd: signal119Allocation(value) };
  if (pl20068.isApprovedPl20068(value)) return pl20068.scheduleExtras(value);
  if (pl20084.isApprovedPl20084(value)) return pl20084.scheduleExtras(value);
  if (pl20071.isApprovedPl20071(value)) return pl20071.scheduleExtras(value);
  if (pl80053.isApprovedPl80053(value)) return pl80053.scheduleExtras(value);
  return pl80041.scheduleExtras(value);
}

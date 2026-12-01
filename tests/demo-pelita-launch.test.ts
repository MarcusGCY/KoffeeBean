import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";
import { POST as goLiveRoute } from "@/app/api/demo/pelita/ops/go-live/route";
import { GET as getLaunch, POST as postLaunch } from "@/app/api/demo/pelita/launch/route";
import { POST as resetRoute } from "@/app/api/demo/pelita/reset/route";
import { PelitaLaunchSchedule } from "@/components/pelita-ops/PelitaLaunchSchedule";
import { PelitaProductCard } from "@/components/pelita/PelitaProductCard";
import { PelitaProductDetail } from "@/components/pelita/PelitaProductDetail";
import { PelitaProductImage, productArtMode } from "@/components/pelita/PelitaProductImage";
import { PelitaPartnerPurchases } from "@/components/pelita/PelitaPartnerPurchases";
import { PelitaStorefront } from "@/components/pelita/PelitaStorefront";
import {
  formatGoLiveSgt,
  isLaunchLive,
  isPromoActive,
  isSafeImageUrl,
  LAUNCH_INDEX_KEY,
  launchPreviewBanner,
  presentPromo,
  productLiveUrl,
  productPreviewUrl,
  targetedLabel,
  toScheduleRow,
  type LaunchConfig,
} from "@/lib/demo/launch";
import { applyLaunchConfigs, applyLaunchesToPartners, resolveProductPage } from "@/lib/demo/launch-view";
import { builtinLaunch as builtinPackage } from "@/lib/demo/launch-packages";
import { PL20055_SIGNAL, builtinLaunch } from "@/lib/demo/pl-20055-package";
import {
  PL20055_SIGNAL_119,
  PL20055_SIGNAL_119_ECONOMICS,
  signal119Allocation,
} from "@/lib/demo/pl-20055-signal-119";
import { PL20068_ECONOMICS, PL20068_RANGING, PL20068_SIGNAL } from "@/lib/demo/pl-20068-package";
import {
  PL20071_DC_RESERVE,
  PL20071_ECONOMICS,
  PL20071_ON_SHELF_NOTE,
  PL20071_RANGING,
  PL20071_SIGNAL,
} from "@/lib/demo/pl-20071-package";
import { PL20084_DC_RESERVE, PL20084_ECONOMICS, PL20084_RANGING, PL20084_SIGNAL } from "@/lib/demo/pl-20084-package";
import { PL80041_DC_RESERVE, PL80041_ECONOMICS, PL80041_RANGING, PL80041_SIGNAL } from "@/lib/demo/pl-80041-package";
import {
  PL80053_DC_RESERVE,
  PL80053_ECONOMICS,
  PL80053_ON_SHELF_NOTE,
  PL80053_RANGING,
  PL80053_SIGNAL,
} from "@/lib/demo/pl-80053-package";
import { loadScenario } from "@/lib/demo/scenario";
import { storefrontView } from "@/lib/demo/storefront";
import { partnerOffers } from "@/lib/demo/yuu-partners";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => undefined,
}));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();
  return { ...actual, useRouter: () => ({ refresh: () => undefined, push: () => undefined }) };
});

const SECRET = "test-bi-api-secret-0123456789";
const ROOT = path.resolve(__dirname, "..");
const NOW = Date.parse("2026-11-26T01:00:00.000Z");
const FUTURE = "2026-12-01T09:00:00+08:00";
const PAST = "2026-11-01T09:00:00+08:00";
const scenario = loadScenario();

type Command = (string | number)[];

let store: Map<string, string>;
let scanEnabled: boolean;
let now: number;

function execute(commands: Command[]): unknown[] {
  return commands.map((command) => {
    const [name, key, ...rest] = command as [string, string, ...(string | number)[]];
    if (name === "SCAN") {
      if (!scanEnabled) return { error: "unsupported SCAN" };
      const matchAt = command.indexOf("MATCH");
      const pattern = String(command[matchAt + 1] ?? "*");
      const source = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
      const keys = [...store.keys()].filter((item) => new RegExp(`^${source}$`).test(item));
      return { result: ["0", keys] };
    }
    if (name === "GET") return { result: store.get(key) ?? null };
    if (name === "SET") {
      store.set(key, String(rest[0]));
      return { result: "OK" };
    }
    if (name === "DEL") return { result: store.delete(key) ? 1 : 0 };
    if (name === "LRANGE") return { result: [] };
    return { error: `unsupported ${name}` };
  });
}

function useRedis() {
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example";
  process.env.UPSTASH_REDIS_REST_TOKEN = "redis-token";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => Response.json(execute(JSON.parse(String(init?.body)) as Command[]))),
  );
}

function openGate() {
  process.env.KB_DEMO_TRACK = "pelita";
  process.env.APPROVAL_SECRET = "test-approval-secret";
}

function bearer(url: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${SECRET}`);
  if (init.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  return new Request(url, { ...init, headers });
}

function demoPost(url: string, body?: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { origin: "https://x.test", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function launchBody(overrides: Record<string, unknown> = {}) {
  return {
    sku: "PL-20055",
    title: "Night magnesium",
    subtitle: "One capsule before bed",
    longCopy: "A calm evening mineral for the wind-down hour.",
    bullets: ["Take one capsule", "With water"],
    size: "90 capsules",
    category: "Vitamins & supplements",
    supplier: "Northwind Labs",
    imageUrl: "/images/pelita/PL-20055.png",
    shelfPriceCents: 3290,
    promo: {
      type: "pct_off",
      label: "Launch 20% off",
      pctOff: 20,
      startsAt: PAST,
      endsAt: FUTURE,
    },
    memberOffer: {
      memberPriceCents: 2790,
      bonusPoints: 150,
      segmentLabel: "yuu Wellness Repeat Shoppers",
      headline: "Member launch price",
    },
    stores: ["Harbour Mart", "Ridge Pharmacy", "Eastlink Grocery"],
    goLiveAt: FUTURE,
    status: "scheduled",
    ...overrides,
  };
}

async function save(overrides: Record<string, unknown> = {}) {
  const res = await postLaunch(
    bearer("https://x.test/api/demo/pelita/launch", { method: "POST", body: JSON.stringify(launchBody(overrides)) }),
  );
  expect(res.status).toBe(200);
  return res;
}

async function productPage(sku: string, preview = false) {
  const Page = (await import("@/app/demo/pelita/product/[sku]/page")).default;
  return Page({
    params: Promise.resolve({ sku }),
    searchParams: Promise.resolve(preview ? { preview: "1" } : {}),
  });
}

function html(node: ReactElement): string {
  return renderToStaticMarkup(node);
}

function partnerCard(markup: string, sku: string): string {
  const start = markup.indexOf(`data-yuu-partner="${sku}"`);
  const next = markup.indexOf("data-yuu-partner=", start + 10);
  return markup.slice(start, next === -1 ? undefined : next);
}

beforeEach(() => {
  store = new Map([
    ["kb:chat:h:user-1", "7"],
    ["kb:demo:pelita:unlisted", "keep"],
  ]);
  scanEnabled = true;
  now = NOW;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  process.env.BI_API_SECRET = SECRET;
  useRedis();
  openGate();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.BI_API_SECRET;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KB_DEMO_TRACK;
  delete process.env.APPROVAL_SECRET;
});

describe("launch visibility, promo window, and image urls", () => {
  it("is live only for status live, or a schedule whose go-live instant has arrived", () => {
    expect(isLaunchLive({ status: "draft" }, NOW)).toBe(false);
    expect(isLaunchLive({ status: "draft", goLiveAt: PAST }, NOW)).toBe(false);
    expect(isLaunchLive({ status: "scheduled" }, NOW)).toBe(false);
    expect(isLaunchLive({ status: "scheduled", goLiveAt: FUTURE }, NOW)).toBe(false);
    expect(isLaunchLive({ status: "scheduled", goLiveAt: FUTURE }, Date.parse(FUTURE))).toBe(true);
    expect(isLaunchLive({ status: "scheduled", goLiveAt: PAST }, NOW)).toBe(true);
    expect(isLaunchLive({ status: "live", goLiveAt: FUTURE }, NOW)).toBe(true);
  });

  it("keeps a promo active only inside startsAt and endsAt, including the endpoints", () => {
    const start = Date.parse(PAST);
    const end = Date.parse(FUTURE);
    expect(isPromoActive({ startsAt: PAST, endsAt: FUTURE }, start)).toBe(true);
    expect(isPromoActive({ startsAt: PAST, endsAt: FUTURE }, end)).toBe(true);
    expect(isPromoActive({ startsAt: PAST, endsAt: FUTURE }, start - 1)).toBe(false);
    expect(isPromoActive({ startsAt: PAST, endsAt: FUTURE }, end + 1)).toBe(false);
    expect(isPromoActive({}, NOW)).toBe(true);
    expect(presentPromo({ type: "pct_off", pctOff: 20, startsAt: FUTURE }, 3290, NOW)).toBeNull();
    expect(presentPromo({ type: "pct_off", pctOff: 20, endsAt: PAST }, 3290, NOW)).toBeNull();
    expect(presentPromo({ type: "pct_off", pctOff: 20, startsAt: PAST, endsAt: FUTURE }, 3290, NOW)).toMatchObject({
      type: "pct_off",
      payCents: 2632,
      wasCents: 3290,
      label: "20% off",
    });
    expect(presentPromo({ type: "multibuy", buyQty: 2, bundlePriceCents: 5590, label: "2 for S$55.90" }, 3290, NOW)).toMatchObject({
      type: "multibuy",
      label: "2 for S$55.90",
      payCents: 3290,
      wasCents: null,
    });
    expect(presentPromo({ type: "member_price", memberPriceCents: 2790 }, 3290, NOW)).toMatchObject({
      type: "member_price",
      memberPriceCents: 2790,
      label: "Member price",
    });
  });

  it("formats go-live in Singapore time and refuses unsafe image urls", () => {
    expect(formatGoLiveSgt(FUTURE)).toBe("01 Dec 2026, 09:00 SGT");
    expect(launchPreviewBanner({ status: "draft" }, NOW)).toBe("Draft preview");
    expect(launchPreviewBanner({ status: "scheduled", goLiveAt: FUTURE }, NOW)).toBe("Scheduled to go live 01 Dec 2026, 09:00 SGT");
    expect(launchPreviewBanner({ status: "scheduled", goLiveAt: PAST }, NOW)).toBeNull();
    expect(targetedLabel("yuu Wellness Repeat Shoppers")).toBe("Targeted: yuu Wellness Repeat Shoppers");
    expect(targetedLabel("Targeted: yuu Wellness Repeat Shoppers")).toBe("Targeted: yuu Wellness Repeat Shoppers");
    expect(isSafeImageUrl("/images/pelita/PL-20055.png")).toBe(true);
    expect(isSafeImageUrl("https://cdn.example.com/pack.png")).toBe(true);
    for (const bad of ["javascript:alert(1)", "http://cdn.example.com/a.png", "//cdn.example.com/a.png", "/images/../secret.png", "data:text/html,hi"]) {
      expect(isSafeImageUrl(bad), bad).toBe(false);
    }
    expect(productPreviewUrl("PL-20055")).toBe("/pelita/product/PL-20055?preview=1");
    expect(productLiveUrl("PL-20055")).toBe("/pelita/product/PL-20055");
  });

  it("routes /pelita/product/[sku] through the existing /pelita rewrite", async () => {
    const rules = await nextConfig.rewrites?.();
    expect(Array.isArray(rules)).toBe(true);
    expect(rules).toEqual(
      expect.arrayContaining([
        { source: "/pelita", destination: "/demo/pelita" },
        { source: "/pelita/:path*", destination: "/demo/pelita/:path*" },
      ]),
    );
    expect("/pelita/product/PL-20055".replace(/^\/pelita(?=\/|$)/, "/demo/pelita")).toBe("/demo/pelita/product/PL-20055");
  });
});

describe("POST and GET /api/demo/pelita/launch", () => {
  it("returns 503 when BI_API_SECRET is unset and 401 for a missing or wrong bearer", async () => {
    delete process.env.BI_API_SECRET;
    const closed = await postLaunch(bearer("https://x.test/api/demo/pelita/launch", { method: "POST", body: "{}" }));
    expect(closed.status).toBe(503);
    expect(await closed.json()).toEqual({ error: "unconfigured" });
    expect((await getLaunch(new Request("https://x.test/api/demo/pelita/launch"))).status).toBe(503);

    process.env.BI_API_SECRET = SECRET;
    for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: SECRET }, { "x-bi-secret": "wrong" }]) {
      const res = await postLaunch(new Request("https://x.test/api/demo/pelita/launch", { method: "POST", headers, body: "{}" }));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unauthorized" });
      expect((await getLaunch(new Request("https://x.test/api/demo/pelita/launch", { headers }))).status).toBe(401);
    }
    expect([...store.keys()].filter((key) => key.startsWith("kb:demo:pelita:launch:"))).toEqual([]);
  });

  it("rejects an invalid body and accepts a scheduled launch with the public urls", async () => {
    const badJson = await postLaunch(bearer("https://x.test/api/demo/pelita/launch", { method: "POST", body: "{" }));
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toEqual({ error: "invalid_json" });

    const cases: Record<string, unknown>[] = [
      launchBody({ sku: "" }),
      launchBody({ sku: "bad sku" }),
      launchBody({ sku: "index" }),
      launchBody({ title: "" }),
      launchBody({ shelfPriceCents: 0 }),
      launchBody({ shelfPriceCents: 32.9 }),
      launchBody({ status: "scheduled", goLiveAt: undefined }),
      launchBody({ imageUrl: "javascript:alert(1)" }),
      launchBody({ imageUrl: "http://cdn.example.com/a.png" }),
      launchBody({ imageUrl: "//cdn.example.com/a.png" }),
      launchBody({ promo: { type: "pct_off", startsAt: FUTURE, endsAt: PAST } }),
      launchBody({ status: "nope" }),
    ];
    for (const body of cases) {
      const res = await postLaunch(bearer("https://x.test/api/demo/pelita/launch", { method: "POST", body: JSON.stringify(body) }));
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(await res.json()).toMatchObject({ error: "invalid_body" });
    }
    expect(store.has(LAUNCH_INDEX_KEY)).toBe(false);

    const created = await save();
    expect(await created.json()).toEqual({
      ok: true,
      sku: "PL-20055",
      status: "scheduled",
      isLive: false,
      goLiveAt: FUTURE,
      previewUrl: "/pelita/product/PL-20055?preview=1",
      liveUrl: "/pelita/product/PL-20055",
    });

    const httpsImage = await save({ sku: "WEB-1", imageUrl: "https://cdn.example.com/pack.png", status: "live", goLiveAt: undefined });
    expect(httpsImage.status).toBe(200);

    const one = await getLaunch(bearer("https://x.test/api/demo/pelita/launch?sku=PL-20055"));
    expect(one.status).toBe(200);
    const payload = (await one.json()) as { ok: boolean; isLive: boolean; config: LaunchConfig; previewUrl: string; liveUrl: string };
    expect(payload.ok).toBe(true);
    expect(payload.isLive).toBe(false);
    expect(payload.previewUrl).toBe("/pelita/product/PL-20055?preview=1");
    expect(payload.liveUrl).toBe("/pelita/product/PL-20055");
    expect(payload.config).toMatchObject({
      sku: "PL-20055",
      title: "Night magnesium",
      shelfPriceCents: 3290,
      imageUrl: "/images/pelita/PL-20055.png",
      status: "scheduled",
      bullets: ["Take one capsule", "With water"],
      memberOffer: { memberPriceCents: 2790, bonusPoints: 150, segmentLabel: "yuu Wellness Repeat Shoppers" },
    });

    const list = await getLaunch(bearer("https://x.test/api/demo/pelita/launch"));
    const listed = (await list.json()) as { launches: { sku: string }[] };
    expect(listed.launches.map((row) => row.sku)).toEqual(["PL-20055", "PL-20068", "PL-20071", "PL-20084", "PL-80041", "PL-80053", "WEB-1"]);

    expect((await getLaunch(bearer("https://x.test/api/demo/pelita/launch?sku=MISSING"))).status).toBe(404);
    expect((await getLaunch(bearer("https://x.test/api/demo/pelita/launch?sku=bad sku"))).status).toBe(400);

    const past = await save({ sku: "PAST-1", status: "scheduled", goLiveAt: PAST });
    expect(await past.json()).toMatchObject({ status: "scheduled", isLive: true });
    const draft = await save({ sku: "DRAFT-1", status: "draft", goLiveAt: PAST });
    expect(await draft.json()).toMatchObject({ status: "draft", isLive: false, goLiveAt: PAST });
    const forced = await save({ sku: "LIVE-1", status: "live", goLiveAt: FUTURE });
    expect(await forced.json()).toMatchObject({ status: "live", isLive: true });
  });

  it("returns 503 when redis is not configured", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const res = await postLaunch(bearer("https://x.test/api/demo/pelita/launch", { method: "POST", body: JSON.stringify(launchBody({ status: "live" })) }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "store_unavailable" });
    expect((await getLaunch(bearer("https://x.test/api/demo/pelita/launch"))).status).toBe(503);
  });
});

describe("shelf visibility and reset", () => {
  it("hides a future schedule from the shop, previews it, and shows it once the time arrives", async () => {
    await save();
    await expect(productPage("PL-20055")).rejects.toMatchObject({ digest: expect.stringContaining("404") });

    const preview = html(await productPage("PL-20055", true));
    expect(preview).toContain('data-pdp-state="preview"');
    expect(preview).toContain("Scheduled to go live 01 Dec 2026, 09:00 SGT");
    expect(preview).toContain("Night magnesium");
    expect(preview).toContain("data-long-copy");
    expect(preview).toContain("Take one capsule");
    expect(preview).toContain("Northwind Labs");
    expect(preview).toContain('data-promo="pct_off"');
    expect(preview).toContain("S$26.32");
    expect(preview).toContain("S$32.90");
    expect(preview).toContain("Member S$27.90");
    expect(preview).toContain("150 bonus points");
    expect(preview).toContain("Targeted: yuu Wellness Repeat Shoppers");
    expect(preview).toContain('data-store="Harbour Mart"');
    expect(preview).toContain('src="/images/pelita/PL-20055.png"');
    expect(preview).toContain("Add to bag");

    const Page = (await import("@/app/demo/pelita/page")).default;
    const before = html(await Page());
    expect(before).not.toContain("Night magnesium");
    expect(before).not.toContain('data-product-id="PL-20055"');

    const Yuu = (await import("@/app/demo/pelita/yuu/page")).default;
    const yuuBefore = html(await Yuu());
    expect(partnerCard(yuuBefore, "PL-20055")).toContain("Not at Pelita");
    expect(partnerCard(yuuBefore, "PL-20055")).not.toContain("Also at Pelita");

    now = Date.parse(FUTURE);
    const live = html(await productPage("PL-20055"));
    expect(live).toContain('data-pdp-state="live"');
    expect(live).not.toContain("data-preview-banner");
    expect(html(await Page())).toContain("Night magnesium");
    expect(html(await Page())).toContain('href="/pelita/product/PL-20055"');
    const yuuAfter = html(await Yuu());
    expect(partnerCard(yuuAfter, "PL-20055")).toContain("Also at Pelita");
  });

  it("keeps the catalogue and the listed flag working when no launch config exists", async () => {
    const vit = scenario.catalogue.find((item) => item.id === "PL-10011")!;
    const shown = html(await productPage(vit.id));
    expect(shown).toContain(vit.name);
    expect(shown).toContain(`data-sku="${vit.id}"`);
    expect(shown).toContain("Add to bag");
    await expect(productPage("PL-20055")).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    const seeded = html(await productPage("PL-20055", true));
    expect(seeded).toContain("Pelita Wellness Magnesium Glycinate 400 mg (90 Capsules)");
    expect(seeded).toContain("Scheduled to go live 04 Dec 2026, 09:00 SGT");

    store.set("kb:demo:pelita:listed", "1");
    const listed = html(await productPage("PL-20055"));
    expect(listed).toContain("Pelita Wellness Magnesium Glycinate 400 mg (90 Capsules)");
    expect(listed).toContain('src="/images/pelita/PL-20055.png"');
    expect(listed).not.toContain("data-preview-banner");

    const hidden = resolveProductPage({ sku: "PL-20055", scenario, listed: false, config: null, preview: true, now: NOW });
    expect(hidden.hidden).toBe(true);
    expect(applyLaunchConfigs(storefrontView(scenario, { listed: true }), scenario, [])).toEqual(storefrontView(scenario, { listed: true }));
  });

  it("drops an expired promo and a draft preview banner", async () => {
    await save({ promo: { type: "pct_off", pctOff: 20, endsAt: PAST }, status: "live", goLiveAt: undefined });
    const expired = html(await productPage("PL-20055"));
    expect(expired).not.toContain("data-promo");
    expect(expired).toContain("S$32.90");
    expect(expired).not.toContain("S$26.32");

    await save({ sku: "DRAFT-9", status: "draft", goLiveAt: undefined, promo: undefined, memberOffer: undefined });
    await expect(productPage("DRAFT-9")).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(html(await productPage("DRAFT-9", true))).toContain("Draft preview");
  });

  it("clears launch keys on reset, including keys missing from the index, and leaves foreign keys", async () => {
    await save();
    store.set("kb:demo:pelita:launch:ORPHAN", "{\"sku\":\"ORPHAN\"}");
    store.set("kb:demo:pelita:stage", "4");
    expect(store.has(LAUNCH_INDEX_KEY)).toBe(true);

    const res = await resetRoute(demoPost("https://x.test/api/demo/pelita/reset"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ stage: 0, listed: false, approvals: {}, audit: [] });
    expect(store.has("kb:demo:pelita:launch:PL-20055")).toBe(false);
    expect(store.has("kb:demo:pelita:launch:ORPHAN")).toBe(false);
    expect(store.has(LAUNCH_INDEX_KEY)).toBe(false);
    expect(store.get("kb:chat:h:user-1")).toBe("7");
    expect(store.get("kb:demo:pelita:unlisted")).toBe("keep");
    expect(store.get("kb:demo:pelita:stage")).toBe("0");
    expect(store.get("kb:demo:pelita:listed")).toBe("0");

    const list = await getLaunch(bearer("https://x.test/api/demo/pelita/launch"));
    const body = (await list.json()) as { launches: { sku: string; status: string; isLive: boolean; goLiveAt: string | null }[] };
    expect(body.launches.map((row) => row.sku)).toEqual(["PL-20055", "PL-20068", "PL-20071", "PL-20084", "PL-80041", "PL-80053"]);
    expect(body.launches[0]).toMatchObject({
      status: "scheduled",
      isLive: false,
      goLiveAt: "2026-12-04T09:00:00+08:00",
      config: { promo: { startsAt: "2026-12-04T09:00:00+08:00", endsAt: "2026-12-18T23:59:59+08:00" } },
    });
  });

  it("still deletes indexed launch keys when SCAN is unavailable", async () => {
    await save({ status: "live" });
    scanEnabled = false;
    const res = await resetRoute(demoPost("https://x.test/api/demo/pelita/reset"));
    expect(res.status).toBe(200);
    expect(store.has("kb:demo:pelita:launch:PL-20055")).toBe(false);
    expect(store.has(LAUNCH_INDEX_KEY)).toBe(false);
    expect(store.get("kb:chat:h:user-1")).toBe("7");
  });
});

describe("ops go live now", () => {
  it("publishes a scheduled sku without the BI secret and the ops panel links to preview and live", async () => {
    await save();
    delete process.env.KB_DEMO_TRACK;
    expect((await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-20055" }))).status).toBe(404);
    openGate();
    expect((await goLiveRoute(new Request("https://x.test/api/demo/pelita/ops/go-live", { method: "POST", body: JSON.stringify({ sku: "PL-20055" }) }))).status).toBe(403);
    expect((await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "bad sku" }))).status).toBe(400);
    expect((await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "NOPE" }))).status).toBe(404);

    const row = toScheduleRow((await (await getLaunch(bearer("https://x.test/api/demo/pelita/launch?sku=PL-20055"))).json() as { config: LaunchConfig }).config, NOW);
    const waiting = html(createElement(PelitaLaunchSchedule, { rows: [row] }));
    expect(waiting).toContain("Launch Schedule &amp; Configs");
    expect(waiting).toContain("scheduled");
    expect(waiting).toContain("Not live yet");
    expect(waiting).toContain("01 Dec 2026, 09:00 SGT");
    expect(waiting).toContain('href="/pelita/product/PL-20055?preview=1"');
    expect(waiting).not.toMatch(/href="\/pelita\/product\/PL-20055"/);
    expect(waiting).toContain("Go live now");
    expect(waiting).toContain('data-go-live="PL-20055"');

    const published = await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-20055" }));
    expect(published.status).toBe(200);
    expect(await published.json()).toEqual({
      ok: true,
      sku: "PL-20055",
      status: "live",
      isLive: true,
      goLiveAt: FUTURE,
      previewUrl: "/pelita/product/PL-20055?preview=1",
      liveUrl: "/pelita/product/PL-20055",
    });
    expect((await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-20055" }))).status).toBe(200);

    const livePage = html(await productPage("PL-20055"));
    expect(livePage).toContain('data-pdp-state="live"');
    expect(livePage).not.toContain("Scheduled to go live");

    const liveRow = toScheduleRow((await (await getLaunch(bearer("https://x.test/api/demo/pelita/launch?sku=PL-20055"))).json() as { config: LaunchConfig }).config, NOW);
    const done = html(createElement(PelitaLaunchSchedule, { rows: [liveRow] }));
    expect(done).toContain("Live now");
    expect(done).toMatch(/href="\/pelita\/product\/PL-20055"/);
    expect(done).not.toContain("Go live now");

    expect(readFileSync(path.join(ROOT, "src/app/api/demo/pelita/ops/go-live/route.ts"), "utf8")).not.toMatch(/BI_API_SECRET/);
    expect(readFileSync(path.join(ROOT, "src/app/api/demo/pelita/ops/go-live/route.ts"), "utf8")).toMatch(/guardDemoWrite\(req\)/);
    expect(readFileSync(path.join(ROOT, "src/app/api/demo/pelita/launch/route.ts"), "utf8")).toMatch(/requireBiSecret\(req\)/);
    expect(readFileSync(path.join(ROOT, "src/lib/demo/launch-client.ts"), "utf8")).toContain("/api/demo/pelita/ops/go-live");
    expect(readFileSync(path.join(ROOT, "src/app/api/demo/pelita/reset/route.ts"), "utf8")).toMatch(/clearLaunchConfigs\(\)/);
  });
});

describe("approved PL-20055 package", () => {
  it("previews the approved copy and image, keeps the push as a draft, and can go live from ops", async () => {
    expect(PL20055_SIGNAL).toEqual({
      id: 101,
      label: "Signal 101",
      handoff: "automated DFI Operation Team handoff",
      supplier: "Evergreen Nutrition",
      erp: "Pelita ERP",
      erpRow: 5,
    });
    expect(builtinLaunch("PL-20055")).toMatchObject({
      goLiveAt: "2026-12-04T09:00:00+08:00",
      status: "scheduled",
      promo: { startsAt: "2026-12-04T09:00:00+08:00", endsAt: "2026-12-18T23:59:59+08:00", memberPriceCents: 2990 },
    });
    const packageSource = readFileSync(path.join(ROOT, "src/lib/demo/pl-20055-package.ts"), "utf8");
    expect(packageSource).toContain("Signal 101");
    expect(packageSource).toContain("erpRow: 5");
    expect(packageSource).not.toContain("Signal 73");
    expect(packageSource).not.toContain("erpRow: 4");
    expect(packageSource).not.toContain("Signal 54");

    const { existsSync, readFileSync: read } = await import("node:fs");
    const { createHash } = await import("node:crypto");
    const png = path.join(ROOT, "public/images/pelita/PL-20055.png");
    expect(existsSync(png)).toBe(true);
    const bytes = read(png);
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("8aa2e13dacbd65b872d021baaada41641c37dc30e34f15041bddb450d886a582");

    const preview = html(await productPage("PL-20055", true));
    expect(preview).toContain("Pelita Wellness Magnesium Glycinate 400 mg (90 Capsules)");
    expect(preview).toContain("90 Capsules");
    expect(preview).toContain("Vitamins &amp; Supplements");
    expect(preview).toContain("Evergreen Nutrition");
    expect(preview).toContain("Gentle, daily magnesium glycinate capsules to support everyday muscle relaxation and evening wind-down. 90 capsules (45-day supply).");
    expect(preview).toContain("each bottle provides 90 capsules sourced from Evergreen Nutrition");
    expect(preview).toContain("Delivers 400 mg magnesium glycinate per serving in easy-to-swallow capsules");
    expect(preview).toContain("Chelated glycinate form selected for gentle daily digestion");
    expect(preview).toContain("Supports normal muscle function and relaxed evening routines");
    expect(preview).toContain("90 capsules per bottle; take as directed on the product label with water");
    expect(preview).toContain("S$32.90");
    expect(preview).toContain("S$29.90");
    expect(preview).toContain("incl. 9% GST");
    expect(preview).toContain("S$30.18 ex GST");
    expect(preview).toContain("S$27.43 ex GST");
    expect(preview).toContain("S$3.00 off");
    expect(preview).toContain("U.P. S$32.90");
    expect(preview).toContain("limit 1 per member");
    expect(preview).toContain("while trial stock lasts");
    expect(preview).not.toContain("2 for S$55.90");
    expect(preview).not.toContain("60 capsules");
    expect(preview).not.toContain("60 Capsules");
    expect(preview).toContain('data-promo="member_price"');
    expect(preview).toContain("yuu Member Intro Price");
    expect(preview).toContain("Member S$29.90");
    expect(preview).toContain('data-store="Ridge Pharmacy · 4 units"');
    expect(preview).toContain('data-store="Harbour Mart · 3 units"');
    expect(preview).toContain('data-store="Eastlink Grocery · 3 units"');
    expect(preview).toContain('data-store="DC reserve · 2 units"');
    expect(preview).toContain('data-store="Pelita Singapore · 0 units"');
    expect(preview).toContain('data-store="Northshore Wellness · 0 units"');
    expect(preview).toContain('data-store="Online · 0 units"');
    expect(preview).toContain("Targeted: Repeat wellness and supplement buyers at Ridge Pharmacy, Harbour Mart, and Eastlink Grocery");
    expect(preview).toContain("yuu aggregates only, zero PII");
    expect(preview).toContain('src="/images/pelita/PL-20055.png"');
    expect(preview).toContain("data-product-image");
    expect(preview).toContain("Scheduled to go live 04 Dec 2026, 09:00 SGT");
    expect(preview).toContain("Promo window: 4 Dec 2026, 9:00 AM SGT – 18 Dec 2026, 11:59 PM SGT, or while trial stock lasts");
    expect(preview).not.toContain("Signal 101");
    expect(preview).not.toContain("Signal 73");

    const Yuu = (await import("@/app/demo/pelita/yuu/page")).default;
    const yuu = html(await Yuu());
    expect(partnerCard(yuu, "PL-20055")).toContain('src="/images/pelita/PL-20055.png"');
    expect(partnerCard(yuu, "PL-80014")).toContain("data-product-art");
    expect(partnerCard(yuu, "PL-80014")).not.toContain("data-product-image");

    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());
    expect(ops).toContain("data-draft-push");
    expect(ops).toContain("Draft only — do not send");
    expect(ops).toContain("New at Pelita: Magnesium Glycinate 400 mg (90 Capsules)");
    expect(ops).toContain("Enjoy our yuu member intro price of S$29.90");
    expect(ops).toContain("(U.P. S$32.90, limit 1 per member) while trial stock lasts.");
    expect(ops).toContain("yuu Member Intro Price S$29.90 incl. 9% GST");
    expect(ops).toContain("Promo window: 4 Dec 2026, 9:00 AM SGT – 18 Dec 2026, 11:59 PM SGT, or while trial stock lasts");
    expect(ops).toContain("Go-live 04 Dec 2026, 09:00 SGT");
    expect(ops).toContain('data-signal="101"');
    expect(ops).toContain("Signal 101 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 5");
    expect(ops).toContain("Go live now");
    expect(ops).not.toMatch(/<button[^>]*>[^<]*Send/);

    const published = await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-20055" }));
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({
      ok: true,
      sku: "PL-20055",
      status: "live",
      isLive: true,
      goLiveAt: "2026-12-04T09:00:00+08:00",
    });
    const live = html(await productPage("PL-20055"));
    expect(live).toContain('data-pdp-state="live"');
    expect(live).not.toContain("Signal 101");
    expect(live).not.toContain("Signal 73");
    expect(live).toContain("Pelita Wellness Magnesium Glycinate 400 mg (90 Capsules)");
    expect(live).toContain('data-promo="member_price"');
    expect(live).toContain("Member S$29.90");
    expect(live).toContain("incl. 9% GST");
    expect(live).not.toContain("data-preview-banner");
    expect(live).not.toContain("2 for S$55.90");
    const Page = (await import("@/app/demo/pelita/page")).default;
    const shelf = html(await Page());
    expect(shelf).toContain('src="/images/pelita/PL-20055.png"');
    expect(shelf).toContain("yuu Member Intro Price S$29.90");
    expect(shelf).toContain("U.P. S$32.90");
    expect(shelf).toContain("limit 1 per member");
    expect(shelf).toContain("Member S$29.90");
    expect(shelf).toContain("incl. 9% GST");
    expect(shelf).toContain("while trial stock lasts");
    expect(shelf).toContain("data-product-art");
    expect(shelf).not.toContain("2 for S$55.90");
  });
});

describe("product card, image fallback, and targeted offer", () => {
  it("links shelf cards to the PDP and falls back from a real image to the kit SVG", () => {
    const card = storefrontView(scenario).deals.products[0]!;
    const shelf = html(createElement(PelitaProductCard, { product: card, onAdd: () => undefined }));
    expect(shelf).toContain(`href="/pelita/product/${card.id}"`);
    expect(shelf).toContain("data-product-art");
    expect(shelf).not.toContain("data-product-image");

    const shot = html(createElement(PelitaProductImage, { imageUrl: "/images/pelita/PL-20055.png", art: "magnesium", alt: "Magnesium" }));
    expect(shot).toContain('data-product-image=""');
    expect(shot).toContain('src="/images/pelita/PL-20055.png"');
    expect(shot).not.toContain("<svg");

    const broken = html(createElement(PelitaProductImage, { imageUrl: "/images/pelita/PL-20055.png", art: "magnesium", alt: "", failed: true }));
    expect(broken).toContain("data-product-art");
    expect(broken).toContain("<svg");
    expect(broken).not.toContain("data-product-image");
    expect(productArtMode("/images/pelita/PL-20055.png", false)).toBe("image");
    expect(productArtMode("/images/pelita/PL-20055.png", true)).toBe("svg");
    expect(productArtMode(null, false)).toBe("svg");
    expect(productArtMode(undefined, false)).toBe("svg");

    const offer = resolveProductPage({
      sku: "NEW-77",
      scenario,
      listed: false,
      preview: false,
      now: NOW,
      config: {
        sku: "NEW-77",
        title: "Evening magnesium",
        shelfPriceCents: 3290,
        status: "live",
        imageUrl: "/images/pelita/PL-20055.png",
        memberOffer: { memberPriceCents: 2790, bonusPoints: 40, segmentLabel: "yuu Wellness Repeat Shoppers" },
        stores: ["Harbour Mart"],
      },
    });
    expect(offer.hidden).toBe(false);
    if (offer.hidden) return;
    const detail = html(createElement(PelitaProductDetail, { product: offer.product, wordmark: scenario.brand.wordmark, yuuSignInHref: "/auth/login?returnTo=%2Fpelita" }));
    expect(detail).toContain("Evening magnesium");
    expect(detail).toContain('src="/images/pelita/PL-20055.png"');
    expect(detail).toContain("Targeted: yuu Wellness Repeat Shoppers");
    expect(detail).toContain("40 bonus points");
    expect(detail).toContain("Member S$27.90");
    expect(detail).toContain('data-store="Harbour Mart"');
    expect(detail).toContain("Add to bag");

    const deals = storefrontView(scenario);
    const hiddenDeals = applyLaunchConfigs(deals, scenario, [{ sku: deals.deals.products[0]!.id, title: "Hidden deal", shelfPriceCents: 100, status: "scheduled", goLiveAt: FUTURE }], NOW);
    expect(hiddenDeals.catalogue.map((item) => item.id)).not.toContain(deals.deals.products[0]!.id);
    expect(hiddenDeals.deals.products.map((item) => item.id)).not.toContain(deals.deals.products[0]!.id);

    const added = applyLaunchConfigs(deals, scenario, [{ sku: "NEW-77", title: "Evening magnesium", shelfPriceCents: 3290, status: "live", imageUrl: "/images/pelita/PL-20055.png" }], NOW);
    expect(added.deals.products[0]).toMatchObject({ id: "NEW-77", imageUrl: "/images/pelita/PL-20055.png", highlight: true });
    const withImage = html(createElement(PelitaStorefront, { view: added }));
    expect(withImage).toContain('src="/images/pelita/PL-20055.png"');
    expect(withImage).toContain('href="/pelita/product/NEW-77"');

    const partners = applyLaunchesToPartners(partnerOffers(scenario, true), scenario, [{ sku: "PL-20055", title: "Night magnesium", shelfPriceCents: 3290, status: "scheduled", goLiveAt: FUTURE, imageUrl: "/images/pelita/PL-20055.png" }], NOW);
    expect(partners.find((item) => item.id === "PL-20055")).toMatchObject({ atPelita: true, imageUrl: "/images/pelita/PL-20055.png" });
    const unlistedPartners = applyLaunchesToPartners(partnerOffers(scenario, false), scenario, [{ sku: "PL-20055", title: "Night magnesium", shelfPriceCents: 3290, status: "scheduled", goLiveAt: FUTURE, imageUrl: "/images/pelita/PL-20055.png" }], NOW);
    expect(unlistedPartners.find((item) => item.id === "PL-20055")).toMatchObject({ atPelita: false, imageUrl: "/images/pelita/PL-20055.png" });
    const partnerHtml = html(
      createElement(PelitaPartnerPurchases, {
        offers: partners,
        account: null,
        signInHref: "/auth/login?returnTo=%2Fpelita%2Fyuu",
        wordmark: scenario.brand.wordmark,
      }),
    );
    expect(partnerHtml).toContain('src="/images/pelita/PL-20055.png"');
    expect(partnerCard(partnerHtml, "PL-20055")).toContain("Also at Pelita");
  });
});

describe("PL-20068 Zinc 25 mg launch package (Signal 107)", () => {
  const GO_LIVE = "2026-12-04T09:00:00+08:00";
  const PROMO_END = "2026-12-18T23:59:59+08:00";

  it("keeps Signal 107 and the draft push in the ops-only package", async () => {
    expect(PL20068_SIGNAL).toEqual({
      id: 107,
      label: "Signal 107",
      handoff: "automated DFI Operation Team handoff",
      supplier: "Evergreen Nutrition",
      erp: "Pelita ERP",
      erpRow: 6,
    });
    expect(PL20055_SIGNAL.erpRow).toBe(5);
    expect(builtinLaunch("PL-20068")).toBeNull();
    expect(builtinPackage("PL-20055")).toEqual(builtinLaunch("PL-20055"));

    const config = builtinPackage("PL-20068")!;
    expect(config).toMatchObject({
      sku: "PL-20068",
      title: "Zinc 25 mg, 60 Tablets",
      subtitle: "A daily zinc tablet from Evergreen Nutrition. 25 mg per tablet, 60 tablets per bottle.",
      longCopy:
        "Zinc 25 mg in an easy one-a-day tablet. Now at Eastlink Grocery. yuu members get an intro price of S$12.90 (usual S$14.90), 4 to 18 Dec, limit 2 per member.",
      bullets: ["25 mg zinc per tablet", "60 tablets per bottle", "Take as directed on the label"],
      size: "60 Tablets",
      supplier: "Evergreen Nutrition",
      imageUrl: "/images/pelita/PL-20068.png",
      shelfPriceCents: 1490,
      status: "scheduled",
      goLiveAt: GO_LIVE,
      promo: { type: "member_price", memberPriceCents: 1290, startsAt: GO_LIVE, endsAt: PROMO_END },
      memberOffer: { memberPriceCents: 1290 },
      stores: ["Eastlink Grocery · 10 units"],
    });
    expect(JSON.stringify(config)).not.toMatch(/Signal 107|erpRow|Pelita ERP|DFI Operation/);
    expect(JSON.stringify(config)).not.toMatch(/\b(clinical|cure|treat|prevent|immune|immunity|certified|doctor)\b/i);
    expect(config.promo!.label).toContain("limit 2 per member");
    expect(config.memberOffer!.segmentLabel).toContain("Eastlink repeat minerals buyers");
    expect(config.memberOffer!.segmentLabel).toContain("PL-20055 magnesium buyers at Eastlink");
    expect(config.memberOffer!.segmentLabel).toContain("zero PII");

    expect(PL20068_ECONOMICS).toMatchObject({
      unitCostExGstCents: 860,
      unitCostInclGstCents: 937,
      regular: { inclGstCents: 1490, exGstCents: 1367, gpCents: 507, gpPct: 37.1 },
      promo: { inclGstCents: 1290, exGstCents: 1183, gpCents: 323, gpPct: 27.3, limitPerMember: 2, supplierFunded: false },
    });
    const exGst = (cents: number) => Math.round(cents / 1.09);
    expect(exGst(1490)).toBe(1367);
    expect(exGst(1290)).toBe(1183);
    expect(1367 - 860).toBe(507);
    expect(1183 - 860).toBe(323);
    expect(Math.round((507 / 1367) * 1000) / 10).toBe(37.1);
    expect(Math.round((323 / 1183) * 1000) / 10).toBe(27.3);

    expect(PL20068_RANGING).toMatchObject({ "eastlink-grocery": 10, "dc-reserve": 2, "harbour-mart": 0, "ridge-pharmacy": 0, "pelita-sg": 0, "northshore-wellness": 0, online: 0 });
  });

  it("ships the packshot image byte for byte", async () => {
    const { createHash } = await import("node:crypto");
    const bytes = readFileSync(path.join(ROOT, "public/images/pelita/PL-20068.png"));
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(16)).toBe(1024);
    expect(bytes.readUInt32BE(20)).toBe(1024);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("9688179be03768123e541111917278f64e0a4e2b78ec28c225a4ce9f1fb69c53");
  });

  it("previews on the PDP for shoppers without any signal metadata and stays hidden until go-live", async () => {
    await expect(productPage("PL-20068")).rejects.toMatchObject({ digest: expect.stringContaining("404") });

    const preview = html(await productPage("PL-20068", true));
    expect(preview).toContain("Zinc 25 mg, 60 Tablets");
    expect(preview).toContain("A daily zinc tablet from Evergreen Nutrition. 25 mg per tablet, 60 tablets per bottle.");
    expect(preview).toContain("Zinc 25 mg in an easy one-a-day tablet. Now at Eastlink Grocery.");
    expect(preview).toContain("25 mg zinc per tablet");
    expect(preview).toContain("60 tablets per bottle");
    expect(preview).toContain("Take as directed on the label");
    expect(preview).toContain("Evergreen Nutrition");
    expect(preview).toContain("S$14.90");
    expect(preview).toContain("S$12.90");
    expect(preview).toContain("S$13.67 ex GST");
    expect(preview).toContain("S$11.83 ex GST");
    expect(preview).toContain("limit 2 per member");
    expect(preview).toContain("Limit 2 per yuu member");
    expect(preview).toContain("Promo window: 4 Dec 2026, 9:00 AM SGT – 18 Dec 2026, 11:59 PM SGT");
    expect(preview).toContain('data-promo="member_price"');
    expect(preview).toContain("Member S$12.90");
    expect(preview).toContain("Targeted: Eastlink repeat minerals buyers");
    expect(preview).toContain("Scheduled to go live 04 Dec 2026, 09:00 SGT");
    expect(preview).toContain('src="/images/pelita/PL-20068.png"');
    expect(preview).toContain("data-product-image");
    expect(preview).toContain('data-store="Eastlink Grocery · 10 units"');
    expect((preview.match(/data-store=/g) ?? []).length).toBe(1);
    for (const hidden of ["Harbour Mart", "Ridge Pharmacy", "Pelita Singapore", "Northshore Wellness", "Online ·", "DC reserve"]) {
      expect(preview).not.toContain(hidden);
    }
    expect(preview).not.toContain("Signal 107");
    expect(preview).not.toContain("Pelita ERP");
    expect(preview).not.toContain("DFI Operation");
    expect(preview).not.toContain("row 6");
    expect(preview).not.toContain("New at Eastlink Grocery");
  });

  it("shows both packages on ops with ops-only Signal 107, a draft-only push, and Go live now", async () => {
    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());
    expect(ops).toContain('data-launch-sku="PL-20055"');
    expect(ops).toContain('data-launch-sku="PL-20068"');
    expect(ops).toContain('data-signal="101"');
    expect(ops).toContain("Signal 101 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 5");
    expect(ops).toContain('data-signal="107"');
    expect(ops).toContain("Signal 107 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 6");
    expect(ops).toContain("Zinc 25 mg, 60 Tablets");
    expect(ops).toContain("Go-live 04 Dec 2026, 09:00 SGT");
    expect(ops).toContain('data-go-live="PL-20068"');
    expect(ops).toContain('href="/pelita/product/PL-20068?preview=1"');
    expect(ops).toContain("S$14.90 incl. 9% GST (S$13.67 ex GST)");
    expect(ops).toContain("yuu Member Intro Price S$12.90 incl. 9% GST (S$11.83 ex GST)");

    const rowStart = ops.indexOf('data-launch-sku="PL-20068"');
    const row = ops.slice(rowStart, ops.indexOf("</li>", rowStart));
    expect(row).toContain("data-draft-push");
    expect(row).toContain("Draft only — do not send");
    expect(ops).toContain("New at Eastlink Grocery: Zinc 25 mg, 60 tablets");
    expect(ops).toContain("yuu intro price S$12.90 (usual S$14.90), 4–18 Dec. Limit 2 per member.");
    expect(ops).not.toMatch(/<button[^>]*>[^<]*Send/);
    expect(readFileSync(path.join(ROOT, "src/lib/demo/pl-20068-package.ts"), "utf8")).not.toMatch(/fetch\(|sendPush|webpush/i);
  });

  it("goes live now from ops and then shows to shoppers with no signal metadata", async () => {
    const published = await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-20068" }));
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({ ok: true, sku: "PL-20068", status: "live", isLive: true, goLiveAt: GO_LIVE });
    expect((JSON.parse(store.get("kb:demo:pelita:launch:PL-20068")!) as LaunchConfig).status).toBe("live");
    expect(store.has("kb:demo:pelita:launch:PL-20055")).toBe(false);

    const live = html(await productPage("PL-20068"));
    expect(live).toContain('data-pdp-state="live"');
    expect(live).toContain("Zinc 25 mg, 60 Tablets");
    expect(live).toContain("Member S$12.90");
    expect(live).toContain('src="/images/pelita/PL-20068.png"');
    expect(live).not.toContain("data-preview-banner");
    expect(live).not.toContain("Signal 107");
    expect(live).not.toContain("Pelita ERP");

    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());
    expect(ops).toContain("Signal 107 · automated DFI Operation Team handoff");
    expect(ops).toContain("Draft only — do not send");
  });
});

describe("PL-20084 Vitamin B Complex 90 Tablets launch package (Signal 111)", () => {
  const GO_LIVE = "2026-12-04T09:00:00+08:00";

  it("keeps Signal 111 ops-only and publishes the regular shelf price only", async () => {
    expect(PL20084_SIGNAL).toEqual({
      id: 111,
      label: "Signal 111",
      handoff: "automated DFI Operation Team handoff",
      supplier: "Evergreen Nutrition",
      erp: "Pelita ERP",
      erpRow: 7,
    });
    expect(PL20068_SIGNAL.erpRow).toBe(6);
    expect(builtinLaunch("PL-20084")).toBeNull();
    expect(builtinPackage("PL-20055")).toEqual(builtinLaunch("PL-20055"));

    const config = builtinPackage("PL-20084")!;
    expect(config).toMatchObject({
      sku: "PL-20084",
      title: "Vitamin B Complex, 90 Tablets",
      subtitle: "A daily vitamin B complex from Evergreen Nutrition. 90 tablets per bottle.",
      longCopy: "Vitamin B Complex in a 90-tablet bottle. Now at Eastlink Grocery.",
      bullets: ["90 tablets per bottle", "Take as directed on the label"],
      size: "90 Tablets",
      supplier: "Evergreen Nutrition",
      imageUrl: "/images/pelita/PL-20084.png",
      shelfPriceCents: 1650,
      status: "scheduled",
      goLiveAt: GO_LIVE,
      stores: ["Eastlink Grocery · 10 units"],
    });
    expect(JSON.stringify(config)).not.toMatch(/Signal 111|erpRow|Pelita ERP|DFI Operation|Jurong|Coral Bay/);
    expect(JSON.stringify(config)).not.toMatch(/\b(clinical|cure|treat|prevent|immune|immunity|certified|doctor|energy)\b/i);
    expect(JSON.stringify(config)).not.toMatch(/\d\s?(mg|mcg|µg|iu)\b/i);
    expect(config.promo).toBeUndefined();
    expect(config.memberOffer).toBeUndefined();
    expect(JSON.stringify(config)).not.toMatch(/14\.50|1450|member|promo|usual|limit|Dec\b|Targeted|New at Eastlink/i);
    expect(JSON.stringify(PL20084_ECONOMICS)).not.toMatch(/promo|1450|1330/);

    expect(PL20084_ECONOMICS).toMatchObject({
      gstPct: 9,
      unitCostExGstCents: 950,
      unitCostInclGstCents: 1036,
      regular: { inclGstCents: 1650, exGstCents: 1514, gpCents: 564, gpPct: 37.2 },
    });
    expect(Math.round(950 * 1.09)).toBe(1036);
    expect(Math.round(1650 / 1.09)).toBe(1514);
    expect(1514 - 950).toBe(564);
    expect(Math.round(((1650 / 1.09 - 950) / (1650 / 1.09)) * 1000) / 10).toBe(37.2);

    expect(PL20084_RANGING).toMatchObject({ "eastlink-grocery": 10, "dc-reserve": 2, "harbour-mart": 0, "ridge-pharmacy": 0, "pelita-sg": 0, "northshore-wellness": 0, online: 0 });
    expect(PL20084_DC_RESERVE).toEqual({ units: 2, location: "DFI Singapore DC / Jurong" });
  });

  it("leaves the catalogue supplier alone while the launch config overrides it", async () => {
    const item = loadScenario().catalogue.find((row) => row.id === "PL-20084")!;
    expect(item.supplier).toBe("Coral Bay Nutrition");
    expect(builtinPackage("PL-20084")!.supplier).toBe("Evergreen Nutrition");
  });

  it("ships the packshot image byte for byte", async () => {
    const { createHash } = await import("node:crypto");
    const bytes = readFileSync(path.join(ROOT, "public/images/pelita/PL-20084.png"));
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(16)).toBe(1024);
    expect(bytes.readUInt32BE(20)).toBe(1024);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("c955777ebba96c929732c13f26da14026616f8b2c13674e34feacd4743950a45");
    const source = readFileSync(path.join(ROOT, "src/lib/demo/pl-20084-package.ts"), "utf8");
    expect(source).not.toMatch(/14\.50|1450|memberPriceCents|member_price|DRAFT_PUSH|New at Eastlink/);
    expect(source).toContain("illustrative Pelita Wellness packaging, not supplier photography");
  });

  it("previews on the PDP for shoppers without any signal metadata and stays hidden until go-live", async () => {
    await expect(productPage("PL-20084")).rejects.toMatchObject({ digest: expect.stringContaining("404") });

    const preview = html(await productPage("PL-20084", true));
    expect(preview).toContain("Vitamin B Complex, 90 Tablets");
    expect(preview).toContain("A daily vitamin B complex from Evergreen Nutrition. 90 tablets per bottle.");
    expect(preview).toContain("Vitamin B Complex in a 90-tablet bottle. Now at Eastlink Grocery.");
    expect(preview).toContain("90 tablets per bottle");
    expect(preview).toContain("Take as directed on the label");
    expect(preview).toContain("Evergreen Nutrition");
    expect(preview).not.toContain("Coral Bay");
    expect(preview).toContain("S$16.50");
    expect(preview).toContain("S$15.14 ex GST");
    for (const gone of ["14.50", "13.30", "usual", "intro price", "Intro Price", "Member S$", "limit 2", "Limit 2", "Promo window", "data-promo", "Targeted", "18 Dec"]) {
      expect(preview).not.toContain(gone);
    }
    expect(preview).toContain("Scheduled to go live 04 Dec 2026, 09:00 SGT");
    expect(preview).toContain('src="/images/pelita/PL-20084.png"');
    expect(preview).toContain("data-product-image");
    expect(preview).toContain('data-store="Eastlink Grocery · 10 units"');
    expect((preview.match(/data-store=/g) ?? []).length).toBe(1);
    for (const hidden of ["Harbour Mart", "Ridge Pharmacy", "Pelita Singapore", "Northshore Wellness", "Online ·", "DC reserve", "Jurong"]) {
      expect(preview).not.toContain(hidden);
    }
    expect(preview).not.toContain("Signal 111");
    expect(preview).not.toContain("Pelita ERP");
    expect(preview).not.toContain("DFI Operation");
    expect(preview).not.toContain("row 7");
    expect(preview).not.toContain("New at Eastlink Grocery");
    expect(preview).not.toContain("yuu intro price");
  });

  it("shows all three packages on ops with ops-only Signal 111, no promo or push draft, and Go live now", async () => {
    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());
    for (const sku of ["PL-20055", "PL-20068", "PL-20084", "PL-80041", "PL-20071"]) expect(ops).toContain(`data-launch-sku="${sku}"`);
    expect(ops).toContain("Signal 101 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 5");
    expect(ops).toContain("Signal 107 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 6");
    expect(ops).toContain('data-signal="111"');
    expect(ops).toContain("Signal 111 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 7");
    expect(ops).toContain("Vitamin B Complex, 90 Tablets");
    expect(ops).toContain("Go-live 04 Dec 2026, 09:00 SGT");
    expect(ops).toContain('data-go-live="PL-20084"');
    expect(ops).toContain('href="/pelita/product/PL-20084?preview=1"');
    expect(ops).toContain("S$16.50 incl. 9% GST (S$15.14 ex GST)");

    const rowStart = ops.indexOf('data-launch-sku="PL-20084"');
    const row = ops.slice(rowStart, ops.indexOf("</li>", rowStart));
    expect(row).toContain("Evergreen Nutrition");
    expect(row).not.toContain("Coral Bay");
    expect(row).toContain("S$16.50");
    for (const gone of ["14.50", "13.30", "usual", "ntro price", "Limit 2", "limit 2", "Promo window", "data-draft-push", "Draft only", "New at Eastlink", "Targeted"]) {
      expect(row).not.toContain(gone);
    }
    expect(ops).not.toMatch(/<button[^>]*>[^<]*Send/);
    expect(readFileSync(path.join(ROOT, "src/lib/demo/pl-20084-package.ts"), "utf8")).not.toMatch(/fetch\(|sendPush|webpush/i);
  });

  it("goes live now from ops and then shows to shoppers with no signal metadata", async () => {
    const published = await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-20084" }));
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({ ok: true, sku: "PL-20084", status: "live", isLive: true, goLiveAt: GO_LIVE });
    expect((JSON.parse(store.get("kb:demo:pelita:launch:PL-20084")!) as LaunchConfig).status).toBe("live");
    expect(store.has("kb:demo:pelita:launch:PL-20055")).toBe(false);
    expect(store.has("kb:demo:pelita:launch:PL-20068")).toBe(false);

    const live = html(await productPage("PL-20084"));
    expect(live).toContain('data-pdp-state="live"');
    expect(live).toContain("Vitamin B Complex, 90 Tablets");
    expect(live).toContain("S$16.50");
    expect(live).not.toContain("14.50");
    expect(live).not.toContain("data-promo");
    expect(live).toContain('src="/images/pelita/PL-20084.png"');
    expect(live).not.toContain("data-preview-banner");
    expect(live).not.toContain("Signal 111");
    expect(live).not.toContain("Pelita ERP");

    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());
    expect(ops).toContain("Signal 111 · automated DFI Operation Team handoff");
    const afterStart = ops.indexOf('data-launch-sku="PL-20084"');
    expect(ops.slice(afterStart, ops.indexOf("</li>", afterStart))).not.toContain("14.50");
  });
});

describe("PL-80041 Collagen Peptides Powder 300 g launch package (Signal 115)", () => {
  const GO_LIVE = "2026-12-04T09:00:00+08:00";

  it("keeps Signal 115 ops-only and publishes the regular shelf price only", async () => {
    expect(PL80041_SIGNAL).toEqual({
      id: 115,
      label: "Signal 115",
      handoff: "automated DFI Operation Team handoff",
      supplier: "Calmleaf Wellness",
      erp: "Pelita ERP",
      erpRow: 8,
    });
    expect(PL20084_SIGNAL.erpRow).toBe(7);
    expect(builtinLaunch("PL-80041")).toBeNull();
    expect(builtinPackage("PL-20084")!.supplier).toBe("Evergreen Nutrition");

    const config = builtinPackage("PL-80041")!;
    expect(config).toMatchObject({
      sku: "PL-80041",
      title: "Collagen Peptides Powder, 300 g",
      subtitle: "Collagen peptides powder from Calmleaf Wellness. 300 g per pouch.",
      longCopy: "Collagen Peptides powder in a 300 g pouch. Now at Harbour Mart, Ridge Pharmacy and Eastlink Grocery.",
      bullets: ["300 g per pouch", "Take as directed on the label"],
      size: "300 g",
      supplier: "Calmleaf Wellness",
      imageUrl: "/images/pelita/PL-80041.png",
      shelfPriceCents: 4290,
      status: "scheduled",
      goLiveAt: GO_LIVE,
      stores: ["Harbour Mart · 4 units", "Ridge Pharmacy · 3 units", "Eastlink Grocery · 3 units"],
    });
    expect(JSON.stringify(config)).not.toMatch(/Signal 115|erpRow|Pelita ERP|DFI Operation|Jurong|Evergreen|Coral Bay/);
    expect(JSON.stringify(config)).not.toMatch(/\b(skin|joint|hair|beauty|clinical|cure|treat|prevent|certified|doctor|energy|flavour|type)\b/i);
    expect(config.promo).toBeUndefined();
    expect(config.memberOffer).toBeUndefined();
    expect(JSON.stringify(config)).not.toMatch(/member|promo|intro|usual|limit|Dec\b|Targeted|New at Harbour|draft|push/i);
    expect(JSON.stringify(PL80041_ECONOMICS)).not.toMatch(/promo/);

    expect(PL80041_ECONOMICS).toMatchObject({
      gstPct: 9,
      unitCostExGstCents: 2455,
      unitCostInclGstCents: 2676,
      regular: { inclGstCents: 4290, exGstCents: 3936, gpCents: 1481, gpPct: 37.6 },
    });
    expect(Math.round(2455 * 1.09)).toBe(2676);
    expect(Math.round(4290 / 1.09)).toBe(3936);
    expect(3936 - 2455).toBe(1481);
    expect(Math.round(((4290 / 1.09 - 2455) / (4290 / 1.09)) * 1000) / 10).toBe(37.6);

    expect(PL80041_RANGING).toMatchObject({ "harbour-mart": 4, "ridge-pharmacy": 3, "eastlink-grocery": 3, "dc-reserve": 2, "pelita-sg": 0, "northshore-wellness": 0, online: 0 });
    expect(PL80041_DC_RESERVE).toEqual({ units: 2, location: "DFI Singapore DC / Jurong" });
  });

  it("leaves the catalogue record alone and uses Calmleaf Wellness from the launch config", async () => {
    const item = loadScenario().catalogue.find((row) => row.id === "PL-80041")!;
    expect(item.supplier).toBe("Calmleaf Wellness");
    expect(item.price).toBe(42.9);
    expect(item.stock).toEqual({ status: "unlisted", qty: 0 });
    expect(builtinPackage("PL-80041")!.supplier).toBe("Calmleaf Wellness");
  });

  it("ships the packshot image byte for byte", async () => {
    const { createHash } = await import("node:crypto");
    const bytes = readFileSync(path.join(ROOT, "public/images/pelita/PL-80041.png"));
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(16)).toBe(1024);
    expect(bytes.readUInt32BE(20)).toBe(1024);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("298e934237c363e43db627caffd665778e83f30c16a9c03452d2fab81c09b33c");
    const source = readFileSync(path.join(ROOT, "src/lib/demo/pl-80041-package.ts"), "utf8");
    expect(source).not.toMatch(/memberPriceCents|member_price|DRAFT_PUSH|New at Harbour/);
    expect(source).toContain("illustrative Pelita Wellness pouch, not Calmleaf supplier photography");
  });

  it("previews on the PDP for shoppers without any signal metadata and stays hidden until go-live", async () => {
    await expect(productPage("PL-80041")).rejects.toMatchObject({ digest: expect.stringContaining("404") });

    const preview = html(await productPage("PL-80041", true));
    expect(preview).toContain("Collagen Peptides Powder, 300 g");
    expect(preview).toContain("Collagen peptides powder from Calmleaf Wellness. 300 g per pouch.");
    expect(preview).toContain("Collagen Peptides powder in a 300 g pouch. Now at Harbour Mart, Ridge Pharmacy and Eastlink Grocery.");
    expect(preview).toContain("300 g per pouch");
    expect(preview).toContain("Take as directed on the label");
    expect(preview).toContain("Calmleaf Wellness");
    expect(preview).toContain("S$42.90");
    expect(preview).toContain("S$39.36 ex GST");
    for (const gone of ["usual", "intro price", "Intro Price", "Member S$", "limit 2", "Limit 2", "Promo window", "data-promo", "Targeted", "18 Dec", "New at Harbour", "yuu intro price"]) {
      expect(preview).not.toContain(gone);
    }
    const main = preview.slice(preview.indexOf("<main"));
    expect(main.match(/S\$\d+\.\d{2}/g)!.filter((price) => price !== "S$42.90" && price !== "S$39.36")).toEqual([]);
    expect(preview).toContain("Scheduled to go live 04 Dec 2026, 09:00 SGT");
    expect(preview).toContain('src="/images/pelita/PL-80041.png"');
    expect(preview).toContain("data-product-image");
    expect(preview).toContain('data-store="Harbour Mart · 4 units"');
    expect(preview).toContain('data-store="Ridge Pharmacy · 3 units"');
    expect(preview).toContain('data-store="Eastlink Grocery · 3 units"');
    expect((preview.match(/data-store=/g) ?? []).length).toBe(3);
    for (const hidden of ["Pelita Singapore", "Northshore Wellness", "Online ·", "DC reserve", "Jurong"]) {
      expect(preview).not.toContain(hidden);
    }
    expect(preview).not.toContain("Signal 115");
    expect(preview).not.toContain("Pelita ERP");
    expect(preview).not.toContain("DFI Operation");
    expect(preview).not.toContain("row 8");
    expect(preview).not.toMatch(/Evergreen|Coral Bay/);
  });

  it("shows all four packages on ops with ops-only Signal 115, no promo or push draft, and Go live now", async () => {
    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());
    expect(ops).toContain('data-launch-sku="PL-80041"');
    expect(ops).toContain('data-signal="115"');
    expect(ops).toContain("Signal 115 · automated DFI Operation Team handoff · Calmleaf Wellness / Pelita ERP row 8");
    expect(ops).toContain("Collagen Peptides Powder, 300 g");
    expect(ops).toContain('data-go-live="PL-80041"');
    expect(ops).toContain('href="/pelita/product/PL-80041?preview=1"');
    expect(ops).toContain("S$42.90 incl. 9% GST (S$39.36 ex GST). Regular shelf price, no promotion.");

    const rowStart = ops.indexOf('data-launch-sku="PL-80041"');
    const row = ops.slice(rowStart, ops.indexOf("</li>", rowStart));
    expect(row).toContain("Calmleaf Wellness");
    expect(row).toContain("S$42.90");
    for (const gone of ["usual", "ntro price", "Limit 2", "limit 2", "Promo window", "data-draft-push", "Draft only", "New at Harbour", "Targeted", "Member S$"]) {
      expect(row).not.toContain(gone);
    }
    expect(ops).not.toMatch(/<button[^>]*>[^<]*Send/);
    expect(readFileSync(path.join(ROOT, "src/lib/demo/pl-80041-package.ts"), "utf8")).not.toMatch(/fetch\(|sendPush|webpush/i);
  });

  it("goes live now from ops and then shows to shoppers with no signal metadata", async () => {
    const published = await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-80041" }));
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({ ok: true, sku: "PL-80041", status: "live", isLive: true, goLiveAt: GO_LIVE });
    expect((JSON.parse(store.get("kb:demo:pelita:launch:PL-80041")!) as LaunchConfig).status).toBe("live");
    for (const other of ["PL-20055", "PL-20068", "PL-20084"]) expect(store.has(`kb:demo:pelita:launch:${other}`)).toBe(false);

    const live = html(await productPage("PL-80041"));
    expect(live).toContain('data-pdp-state="live"');
    expect(live).toContain("Collagen Peptides Powder, 300 g");
    expect(live).toContain("S$42.90");
    expect(live).not.toContain("data-promo");
    expect(live).toContain('src="/images/pelita/PL-80041.png"');
    expect(live).not.toContain("data-preview-banner");
    expect(live).not.toContain("Signal 115");
    expect(live).not.toContain("Pelita ERP");

    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());
    expect(ops).toContain("Signal 115 · automated DFI Operation Team handoff");
  });
});

describe("PL-20055 Signal 119 additive allocation (ERP row 9)", () => {
  const sha = (file: string) => createHash("sha256").update(readFileSync(path.join(ROOT, file))).digest("hex");
  const GO_LIVE = "2026-12-04T09:00:00+08:00";
  const SIGNAL_101_STORES = [
    "Ridge Pharmacy · 4 units",
    "Harbour Mart · 3 units",
    "Eastlink Grocery · 3 units",
    "DC reserve · 2 units",
    "Pelita Singapore · 0 units",
    "Northshore Wellness · 0 units",
    "Online · 0 units",
  ];

  function opsRow(markup: string, sku: string): string {
    const start = markup.indexOf(`data-launch-sku="${sku}"`);
    const next = markup.indexOf('data-launch-sku="', start + 1);
    return markup.slice(start, next === -1 ? markup.indexOf("</section>", start) : next);
  }

  it("leaves the Signal 101 lock, catalogue, other packages, and image byte-identical to main", () => {
    expect(sha("src/lib/demo/pl-20055-package.ts")).toBe("82299c44463555838fb82e7fc2f1a18b51e33d11337fa55f9de3aa1abd293e89");
    expect(sha("src/lib/demo/pl-20068-package.ts")).toBe("7f81e59b5fd09fd6cfba45bf840eed7ea5865bcc9bbb069c1bd187d0ad9a1917");
    expect(sha("src/lib/demo/pl-20084-package.ts")).toBe("70df2858b74906624866861f725827ffb0ba69921b75d5b6cb5b892ffcf6506b");
    expect(sha("src/data/demo-scenario.json")).toBe("781aa364eea722979b9485ba10960fac0fd4d1b845ddcf37ffbcfdda65d557a2");
    expect(sha("public/images/pelita/PL-20055.png")).toBe("8aa2e13dacbd65b872d021baaada41641c37dc30e34f15041bddb450d886a582");
  });

  it("keeps the Signal 101 config, stores, promo, title, and go-live exactly as locked", () => {
    const config = builtinLaunch("PL-20055")!;
    expect(createHash("sha256").update(JSON.stringify(config)).digest("hex")).toBe("0b59472219b47575d1f02656d24b3da15f1e739fea6c8e56d8f2098470664115");
    expect(config.title).toBe("Pelita Wellness Magnesium Glycinate 400 mg (90 Capsules)");
    expect(config.shelfPriceCents).toBe(3290);
    expect(config.stores).toEqual(SIGNAL_101_STORES);
    expect(config.goLiveAt).toBe(GO_LIVE);
    expect(config.promo).toMatchObject({ type: "member_price", memberPriceCents: 2990, startsAt: GO_LIVE, endsAt: "2026-12-18T23:59:59+08:00" });
    expect(config.memberOffer?.memberPriceCents).toBe(2990);
    expect(PL20055_SIGNAL.erpRow).toBe(5);
    expect(PL20055_SIGNAL.id).toBe(101);
    expect(JSON.stringify(config)).not.toMatch(/Signal 119|erpRow|119/);
    expect(builtinPackage("PL-20055")).toEqual(config);
    expect(builtinPackage("PL-20068")!.sku).toBe("PL-20068");
    expect(builtinPackage("PL-20084")!.sku).toBe("PL-20084");
  });

  it("is a sidecar, not a second launch config", () => {
    expect(PL20055_SIGNAL_119).toEqual({
      id: 119,
      label: "Signal 119",
      handoff: "automated DFI Operation Team handoff",
      supplier: "Evergreen Nutrition",
      erp: "Pelita ERP",
      erpRow: 9,
    });
    expect(PL20055_SIGNAL_119_ECONOMICS).toEqual({
      costExGstCents: 1700,
      shelfInclGstCents: 3290,
      shelfExGstCents: 3018,
      gpCents: 1318,
      gpPct: 43.7,
      promo: null,
    });
    const allocation = signal119Allocation(builtinLaunch("PL-20055")!)!;
    const adds = Object.fromEntries(allocation.lines.map((line) => [line.key, line.addUnits]));
    expect(adds).toEqual({
      "eastlink-grocery": 5,
      "harbour-mart": 5,
      "dc-reserve": 2,
      "ridge-pharmacy": 0,
      "pelita-sg": 0,
      "northshore-wellness": 0,
      online: 0,
    });
    expect(allocation.lines.reduce((sum, line) => sum + line.addUnits, 0)).toBe(12);
    const totals = Object.fromEntries(allocation.lines.map((line) => [line.key, line.totalUnits]));
    expect(totals).toMatchObject({ "harbour-mart": 8, "eastlink-grocery": 8, "ridge-pharmacy": 4, "dc-reserve": 4 });
    expect(allocation.lines.find((line) => line.key === "dc-reserve")!.location).toBe("DFI Singapore DC / Jurong");
    expect(builtinPackage("PL-20055")).not.toHaveProperty("allocationAdd");
    expect(Object.keys(JSON.parse(JSON.stringify(builtinPackage("PL-20055")))).sort()).not.toContain("allocationAdd");
  });

  it("keeps the PDP preview and live pages on the Signal 101 stores with no Signal 119 anywhere", async () => {
    const preview = html(await productPage("PL-20055", true));
    const pills = [...preview.matchAll(/data-store="([^"]*)"/g)].map((match) => match[1]);
    expect(pills).toEqual(SIGNAL_101_STORES);
    for (const gone of ["+5", "+2", "Signal 119", "Signal 101", "ERP row 9", "row 9", "Pelita ERP", "119", "8 units"]) {
      expect(preview).not.toContain(gone);
    }
    expect(preview).not.toContain("data-allocation");
    expect(preview).toContain("Member S$29.90");

    await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-20055" }));
    const live = html(await productPage("PL-20055"));
    expect([...live.matchAll(/data-store="([^"]*)"/g)].map((match) => match[1])).toEqual(SIGNAL_101_STORES);
    expect(live).not.toMatch(/Signal 119|ERP row 9|data-allocation|\+5/);
  });

  it("shows the Signal 101 row 5 line and the additive Signal 119 row 9 block on the one PL-20055 ops row", async () => {
    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());

    expect(ops.match(/data-launch-sku="PL-20055"/g)).toHaveLength(1);
    expect(ops.match(/data-go-live="PL-20055"/g)).toHaveLength(1);
    expect(ops.match(/data-allocation="119"/g)).toHaveLength(1);
    expect(ops).toContain('data-signal-add="119"');
    expect(ops).not.toContain('data-signal="119"');

    const row = opsRow(ops, "PL-20055");
    expect(row).toContain('data-signal="101"');
    expect(row).toContain("Signal 101 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 5");
    expect(row).toContain("Signal 119 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 9");
    expect(row).toContain("additive to the locked Signal 101 / ERP row 5 package");
    expect(row).toContain("Not a first ranging and not a replacement");
    expect(row).toContain("Go-live 04 Dec 2026, 09:00 SGT");
    expect(row).toContain("data-price-note");
    expect(row).toContain("data-draft-push");
    expect(row).toContain("yuu Member Intro Price S$29.90 incl. 9% GST");
    expect(row).toContain('data-go-live="PL-20055"');
    expect(row.indexOf('data-signal="101"')).toBeLessThan(row.indexOf('data-allocation="119"'));

    expect(row).toMatch(/data-allocation-line="eastlink-grocery"[^>]*><span[^>]*>Eastlink Grocery \+5<\/span> · Signal 101 lock 3 \+ Signal 119 add 5 = 8/);
    expect(row).toMatch(/data-allocation-line="harbour-mart"[^>]*><span[^>]*>Harbour Mart \+5<\/span> · Signal 101 lock 3 \+ Signal 119 add 5 = 8/);
    expect(row).toMatch(/data-allocation-line="dc-reserve"[^>]*><span[^>]*>DC reserve \+2<\/span> \(DFI Singapore DC \/ Jurong\) · Signal 101 lock 2 \+ Signal 119 add 2 = 4/);
    expect(row).toContain("Ridge Pharmacy +0 · Signal 101 lock 4 + Signal 119 add 0 = 4");
    expect(row).toContain("Pelita Singapore +0");
    expect(row).toContain("Northshore Wellness +0");
    expect(row).toContain("Online +0");
    expect(row).toContain("Cost S$17.00 ex GST. Shelf S$32.90 incl. GST (S$30.18 ex, GP S$13.18, 43.7%). No launch promo on this add.");
    expect(row).toContain("On-shelf 4–7 Dec 2026 SGT. DC by 3 Dec 2026. Signal 101 go-live is unchanged.");

    const other = opsRow(ops, "PL-20068");
    expect(other).not.toContain("data-allocation");
    expect(other).not.toContain("Signal 119");
  });

  it("adds no promo and keeps the Signal 101 yuu intro", async () => {
    const allocation = signal119Allocation(builtinLaunch("PL-20055")!)!;
    expect(allocation.economics.promo).toBeNull();
    expect(JSON.stringify(allocation)).not.toMatch(/29\.90|member_price|memberPrice|yuu/i);
    const config = builtinLaunch("PL-20055")!;
    expect(config.promo).toMatchObject({ type: "member_price", memberPriceCents: 2990, label: expect.stringContaining("S$29.90") });
    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const row = opsRow(html(await Ops()), "PL-20055");
    const block = row.slice(row.indexOf('data-allocation="119"'), row.indexOf("data-price-note"));
    expect(block).not.toMatch(/29\.90|yuu|Promo window|Draft only/);
  });

  it("is not shown for a Redis override that is not the approved Signal 101 package", async () => {
    store.set("kb:demo:pelita:launch:PL-20055", JSON.stringify(launchBody()));
    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const overridden = html(await Ops());
    expect(overridden).toContain('data-launch-sku="PL-20055"');
    expect(overridden).not.toContain("data-allocation");
    expect(overridden).not.toContain("Signal 119");

    expect(signal119Allocation(launchBody() as unknown as LaunchConfig)).toBeNull();
    const reshaped = { ...builtinLaunch("PL-20055")!, stores: ["Harbour Mart · 8 units", "Eastlink Grocery · 8 units", "DC reserve · 4 units", "Ridge Pharmacy · 4 units"] };
    expect(signal119Allocation(reshaped)).toBeNull();
    expect(signal119Allocation({ ...builtinLaunch("PL-20055")!, status: "live" })).not.toBeNull();
  });

  it("never touches Redis, reset, or push sending", () => {
    const source = readFileSync(path.join(ROOT, "src/lib/demo/pl-20055-signal-119.ts"), "utf8");
    expect(source).not.toMatch(/fetch\(|sendPush|webpush|launch-store|\/redis|upstash|launchConfigSchema/i);
    expect(readFileSync(path.join(ROOT, "src/lib/demo/launch-store.ts"), "utf8")).not.toContain("119");
  });
});

describe("PL-20071 Turmeric Curcumin 60 Capsules launch package (Signal 123)", () => {
  const GO_LIVE = "2026-12-04T09:00:00+08:00";

  it("keeps Signal 123 ops-only and publishes the regular shelf price only", async () => {
    expect(PL20071_SIGNAL).toEqual({
      id: 123,
      label: "Signal 123",
      handoff: "automated DFI Operation Team handoff",
      supplier: "Evergreen Nutrition",
      erp: "Pelita ERP",
      erpRow: 10,
    });
    expect(builtinLaunch("PL-20071")).toBeNull();

    const config = builtinPackage("PL-20071")!;
    expect(config).toMatchObject({
      sku: "PL-20071",
      title: "Turmeric Curcumin, 60 Capsules",
      subtitle: "Turmeric curcumin from Evergreen Nutrition. 60 capsules per bottle.",
      longCopy: "Turmeric Curcumin in a 60-capsule bottle. Now at Ridge Pharmacy, Harbour Mart and Eastlink Grocery.",
      bullets: ["60 capsules per bottle", "Take as directed on the label"],
      size: "60 Capsules",
      category: "Vitamins & Supplements",
      supplier: "Evergreen Nutrition",
      imageUrl: "/images/pelita/PL-20071.png",
      shelfPriceCents: 2450,
      status: "scheduled",
      goLiveAt: GO_LIVE,
      stores: ["Ridge Pharmacy · 4 units", "Harbour Mart · 3 units", "Eastlink Grocery · 3 units"],
    });
    expect(config.promo).toBeUndefined();
    expect(config.memberOffer).toBeUndefined();
    expect(config.draftPush).toBeUndefined();
    expect(Object.keys(config)).not.toEqual(expect.arrayContaining(["promo", "memberOffer", "draftPush", "badge", "limit"]));
    expect(JSON.stringify(config)).not.toMatch(/Signal 123|erpRow|Pelita ERP|DFI Operation|Jurong|DC reserve|Pelita Singapore|Northshore|Online/);
    expect(JSON.stringify(config)).not.toMatch(/\b(clinical|cure|treat|prevent|immune|immunity|certified|doctor|energy|joint|inflammation|antioxidant|pepper)\b/i);
    expect(JSON.stringify(config)).not.toMatch(/\d\s?(mg|mcg|µg|iu)\b/i);
    expect(JSON.stringify(config)).not.toMatch(/member|promo|usual|limit|yuu/i);
    expect(JSON.stringify(PL20071_ECONOMICS)).not.toMatch(/promo/);

    expect(PL20071_ECONOMICS).toMatchObject({
      gstPct: 9,
      unitCostExGstCents: 1406,
      unitCostInclGstCents: 1533,
      regular: { inclGstCents: 2450, exGstCents: 2248, gpCents: 842, gpPct: 37.5 },
    });
    expect(Math.round(1406 * 1.09)).toBe(1533);
    expect(Math.round(2450 / 1.09)).toBe(2248);
    expect(2248 - 1406).toBe(842);
    expect(Math.round((842 / 2248) * 1000) / 10).toBe(37.5);
  });

  it("locks the Ivan ranging at 12 units with the DC reserve ops-only", async () => {
    expect(PL20071_RANGING).toEqual({
      "ridge-pharmacy": 4,
      "harbour-mart": 3,
      "eastlink-grocery": 3,
      "dc-reserve": 2,
      "pelita-sg": 0,
      "northshore-wellness": 0,
      online: 0,
    });
    expect(Object.values(PL20071_RANGING).reduce((sum, units) => sum + units, 0)).toBe(12);
    expect(PL20071_DC_RESERVE).toEqual({ units: 2, location: "DFI Singapore DC / Jurong" });
    expect(PL20071_ON_SHELF_NOTE).toBe("On-shelf 4–7 Dec 2026 SGT; DC by 3 Dec 2026.");
  });

  it("keeps the catalogue untouched and the launch config supplier on Evergreen", async () => {
    const { createHash } = await import("node:crypto");
    const catalogue = readFileSync(path.join(ROOT, "src/data/demo-scenario.json"));
    expect(createHash("sha256").update(catalogue).digest("hex")).toBe("781aa364eea722979b9485ba10960fac0fd4d1b845ddcf37ffbcfdda65d557a2");
    const item = loadScenario().catalogue.find((row) => row.id === "PL-20071")!;
    expect(item).toMatchObject({ stock: { status: "unlisted", qty: 0 }, price: 24.5, size: "60 capsules", supplier: "Evergreen Nutrition" });
    expect(builtinPackage("PL-20071")!.supplier).toBe("Evergreen Nutrition");
  });

  it("does not change the extras of the other packages", async () => {
    const { scheduleExtras, packagePriceNote } = await import("@/lib/demo/launch-packages");
    expect(scheduleExtras(builtinPackage("PL-20084")!).signal?.id).toBe(111);
    expect(scheduleExtras(builtinPackage("PL-20068")!).signal?.id).toBe(107);
    expect(scheduleExtras(builtinPackage("PL-20055")!).signal?.id).toBe(101);
    expect(scheduleExtras(builtinPackage("PL-20071")!)).toEqual({
      draftPush: null,
      priceNote: "S$24.50 incl. 9% GST (S$22.48 ex GST). Regular shelf price, no promotion.",
      signal: PL20071_SIGNAL,
    });
    expect(packagePriceNote(builtinPackage("PL-20084")!)).toContain("S$16.50");
    expect(scheduleExtras({ ...builtinPackage("PL-20071")!, sku: "PL-99999" })).toEqual({ draftPush: null, priceNote: null, signal: null });
  });

  it("ships the packshot image byte for byte", async () => {
    const { createHash } = await import("node:crypto");
    const bytes = readFileSync(path.join(ROOT, "public/images/pelita/PL-20071.png"));
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(16)).toBe(1024);
    expect(bytes.readUInt32BE(20)).toBe(1024);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("6c0c83e90eaf1a7c33dee2dcfcb3830dd3523527a8bf5ae33e8d0fce49dcabdd");
    const source = readFileSync(path.join(ROOT, "src/lib/demo/pl-20071-package.ts"), "utf8");
    expect(source).not.toMatch(/memberPriceCents|member_price|DRAFT_PUSH|\bpromo:|memberOffer:|draftPush: \{/);
    expect(source).toContain("illustrative Pelita Wellness packaging, not Evergreen supplier photography");
  });

  it("previews on the PDP with only the three ranged store pills and stays hidden until go-live", async () => {
    await expect(productPage("PL-20071")).rejects.toMatchObject({ digest: expect.stringContaining("404") });

    const preview = html(await productPage("PL-20071", true));
    expect(preview).toContain("Turmeric Curcumin, 60 Capsules");
    expect(preview).toContain("Turmeric curcumin from Evergreen Nutrition. 60 capsules per bottle.");
    expect(preview).toContain("Turmeric Curcumin in a 60-capsule bottle. Now at Ridge Pharmacy, Harbour Mart and Eastlink Grocery.");
    expect(preview).toContain("60 capsules per bottle");
    expect(preview).toContain("Take as directed on the label");
    expect(preview).toContain("Evergreen Nutrition");
    expect(preview).toContain("S$24.50");
    expect(preview).toContain("S$22.48 ex GST");
    for (const gone of ["usual", "intro price", "Intro Price", "Member S$", "limit", "Limit", "Promo window", "data-promo", "Targeted"]) {
      expect(preview).not.toContain(gone);
    }
    expect(preview).toContain("Scheduled to go live 04 Dec 2026, 09:00 SGT");
    expect(preview).toContain('src="/images/pelita/PL-20071.png"');
    expect(preview).toContain("data-product-image");
    expect(preview).toContain('data-store="Ridge Pharmacy · 4 units"');
    expect(preview).toContain('data-store="Harbour Mart · 3 units"');
    expect(preview).toContain('data-store="Eastlink Grocery · 3 units"');
    expect((preview.match(/data-store=/g) ?? []).length).toBe(3);
    expect(preview).not.toMatch(/\+\s?0|· 0 units/);
    for (const hidden of ["Pelita Singapore", "Northshore Wellness", "Online ·", "DC reserve", "Jurong", "Signal 123", "Pelita ERP", "DFI Operation", "row 10"]) {
      expect(preview).not.toContain(hidden);
    }
  });

  it("shows on ops with ops-only Signal 123, no promo or push draft, and goes live without touching other packages", async () => {
    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());
    for (const sku of ["PL-20055", "PL-20068", "PL-20084", "PL-80041", "PL-20071"]) expect(ops).toContain(`data-launch-sku="${sku}"`);
    expect(ops).toContain("Signal 111 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 7");
    expect(ops).toContain('data-signal="123"');
    expect(ops).toContain("Signal 123 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 10");
    expect(ops).toContain('href="/pelita/product/PL-20071?preview=1"');
    expect(ops).toContain("S$24.50 incl. 9% GST (S$22.48 ex GST)");

    const rowStart = ops.indexOf('data-launch-sku="PL-20071"');
    const row = ops.slice(rowStart, ops.indexOf("</li>", rowStart));
    expect(row).toContain("Go-live 04 Dec 2026, 09:00 SGT");
    expect(row).toContain("Evergreen Nutrition");
    for (const gone of ["usual", "ntro price", "Limit", "limit", "Promo window", "data-draft-push", "Draft only", "Targeted"]) {
      expect(row).not.toContain(gone);
    }

    const published = await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-20071" }));
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({ ok: true, sku: "PL-20071", status: "live", isLive: true, goLiveAt: GO_LIVE });
    expect(store.has("kb:demo:pelita:launch:PL-20055")).toBe(false);
    expect(store.has("kb:demo:pelita:launch:PL-20068")).toBe(false);
    expect(store.has("kb:demo:pelita:launch:PL-20084")).toBe(false);

    const live = html(await productPage("PL-20071"));
    expect(live).toContain('data-pdp-state="live"');
    expect(live).toContain("S$24.50");
    expect(live).not.toContain("data-promo");
    expect(live).not.toContain("Signal 123");
    expect((live.match(/data-store=/g) ?? []).length).toBe(3);
  });
});

describe("PL-80053 Melatonin-free Sleep Gummies 30 Gummies launch package (Signal 131)", () => {
  const GO_LIVE = "2026-12-04T09:00:00+08:00";

  it("keeps Signal 131 ops-only and publishes the regular shelf price only", async () => {
    expect(PL80053_SIGNAL).toEqual({
      id: 131,
      label: "Signal 131",
      handoff: "automated DFI Operation Team handoff",
      supplier: "Evergreen Nutrition",
      erp: "Pelita ERP",
      erpRow: 12,
    });
    expect(builtinLaunch("PL-80053")).toBeNull();

    const config = builtinPackage("PL-80053")!;
    expect(config).toMatchObject({
      sku: "PL-80053",
      title: "Melatonin-free Sleep Gummies, 30 Gummies",
      subtitle: "Melatonin-free sleep gummies from Evergreen Nutrition. 30 gummies.",
      longCopy: "Melatonin-free sleep gummies. 30 gummies. Now at Ridge Pharmacy, Harbour Mart and Eastlink Grocery.",
      bullets: ["30 gummies", "Take as directed on the label"],
      size: "30 Gummies",
      category: "Wellness",
      supplier: "Evergreen Nutrition",
      imageUrl: "/images/pelita/PL-80053.png",
      shelfPriceCents: 1890,
      status: "scheduled",
      goLiveAt: GO_LIVE,
      stores: ["Ridge Pharmacy · 4 units", "Harbour Mart · 3 units", "Eastlink Grocery · 3 units"],
    });
    expect(config.promo).toBeUndefined();
    expect(config.memberOffer).toBeUndefined();
    expect(config.draftPush).toBeUndefined();
    expect(Object.keys(config)).not.toEqual(expect.arrayContaining(["promo", "memberOffer", "draftPush", "badge", "limit"]));
    expect(JSON.stringify(config)).not.toMatch(/Signal 131|erpRow|Pelita ERP|DFI Operation|Jurong|DC reserve|Pelita Singapore|Northshore|Online/);
    expect(JSON.stringify(config)).not.toMatch(/\d\s?(mg|mcg|µg|iu)\b/i);
    expect(JSON.stringify(config)).not.toMatch(/member(?!-)|promo|usual|limit|yuu/i);
    expect(JSON.stringify(PL80053_ECONOMICS)).not.toMatch(/promo/);

    expect(PL80053_ECONOMICS).toMatchObject({
      gstPct: 9,
      unitCostExGstCents: 1087,
      unitCostInclGstCents: 1185,
      regular: { inclGstCents: 1890, exGstCents: 1734, gpCents: 647, gpPct: 37.3 },
    });
    expect(Math.round(1087 * 1.09)).toBe(1185);
    expect(Math.round(1890 / 1.09)).toBe(1734);
    expect(1734 - 1087).toBe(647);
    expect(Math.round((647 / 1734) * 1000) / 10).toBe(37.3);
  });

  it("locks the ranging at 12 units with the DC reserve ops-only", async () => {
    expect(PL80053_RANGING).toEqual({
      "ridge-pharmacy": 4,
      "harbour-mart": 3,
      "eastlink-grocery": 3,
      "dc-reserve": 2,
      "pelita-sg": 0,
      "northshore-wellness": 0,
      online: 0,
    });
    expect(Object.values(PL80053_RANGING).reduce((sum, units) => sum + units, 0)).toBe(12);
    expect(PL80053_DC_RESERVE).toEqual({ units: 2, location: "DFI Singapore DC / Jurong" });
    expect(PL80053_ON_SHELF_NOTE).toBe("On-shelf 4–7 Dec 2026 SGT; DC by 3 Dec 2026.");
  });

  it("keeps the catalogue untouched and the launch config supplier on Evergreen", async () => {
    const { createHash } = await import("node:crypto");
    const catalogue = readFileSync(path.join(ROOT, "src/data/demo-scenario.json"));
    expect(createHash("sha256").update(catalogue).digest("hex")).toBe("781aa364eea722979b9485ba10960fac0fd4d1b845ddcf37ffbcfdda65d557a2");
    const item = loadScenario().catalogue.find((row) => row.id === "PL-80053")!;
    expect(item).toMatchObject({
      name: "Melatonin-free sleep gummies",
      size: "30 gummies",
      price: 18.9,
      promo: null,
      memberPrice: null,
      stock: { status: "unlisted", qty: 0 },
      supplier: "Calmleaf Wellness",
    });
    expect(builtinPackage("PL-80053")!.supplier).toBe("Evergreen Nutrition");
  });

  it("does not change the extras of the other packages", async () => {
    const { scheduleExtras, packagePriceNote } = await import("@/lib/demo/launch-packages");
    expect(scheduleExtras(builtinPackage("PL-20084")!).signal?.id).toBe(111);
    expect(scheduleExtras(builtinPackage("PL-20068")!).signal?.id).toBe(107);
    expect(scheduleExtras(builtinPackage("PL-20055")!).signal?.id).toBe(101);
    expect(scheduleExtras(builtinPackage("PL-20071")!).signal?.id).toBe(123);
    expect(scheduleExtras(builtinPackage("PL-80053")!)).toEqual({
      draftPush: null,
      priceNote: "S$18.90 incl. 9% GST (S$17.34 ex GST). Regular shelf price, no promotion.",
      signal: PL80053_SIGNAL,
    });
    expect(packagePriceNote(builtinPackage("PL-20084")!)).toContain("S$16.50");
    expect(packagePriceNote(builtinPackage("PL-20071")!)).toContain("S$24.50");
    expect(scheduleExtras({ ...builtinPackage("PL-80053")!, sku: "PL-99999" })).toEqual({ draftPush: null, priceNote: null, signal: null });
  });

  it("ships the packshot and package source byte for byte", async () => {
    const { createHash } = await import("node:crypto");
    const bytes = readFileSync(path.join(ROOT, "public/images/pelita/PL-80053.png"));
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(16)).toBe(1024);
    expect(bytes.readUInt32BE(20)).toBe(1024);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("f2e8fc3843a96752c57750089e4e474bbe7aa0c95986de48e9939d0bcceb89dc");
    const sourceBytes = readFileSync(path.join(ROOT, "src/lib/demo/pl-80053-package.ts"));
    expect(createHash("sha256").update(sourceBytes).digest("hex")).toBe("d527e05ca13e2f008cfef20eb42746ae7785f3707106b408e106eadf38a9dbf6");
    const source = sourceBytes.toString("utf8");
    expect(source).not.toMatch(/memberPriceCents|member_price|DRAFT_PUSH|\bpromo:|memberOffer:|draftPush: \{/);
    expect(source).toContain("illustrative Pelita Wellness packaging, not Evergreen supplier photography");
  });

  it("previews on the PDP with only the three ranged store pills and stays hidden until go-live", async () => {
    await expect(productPage("PL-80053")).rejects.toMatchObject({ digest: expect.stringContaining("404") });

    const preview = html(await productPage("PL-80053", true));
    expect(preview).toContain("Melatonin-free Sleep Gummies, 30 Gummies");
    expect(preview).toContain("Melatonin-free sleep gummies from Evergreen Nutrition. 30 gummies.");
    expect(preview).toContain("Melatonin-free sleep gummies. 30 gummies. Now at Ridge Pharmacy, Harbour Mart and Eastlink Grocery.");
    expect(preview).toContain("Take as directed on the label");
    expect(preview).toContain("Evergreen Nutrition");
    expect(preview).toContain("S$18.90");
    expect(preview).toContain("S$17.34 ex GST");
    for (const gone of ["usual", "intro price", "Intro Price", "Member S$", "limit", "Limit", "Promo window", "data-promo", "Targeted"]) {
      expect(preview).not.toContain(gone);
    }
    expect(preview).toContain("Scheduled to go live 04 Dec 2026, 09:00 SGT");
    expect(preview).toContain('src="/images/pelita/PL-80053.png"');
    expect(preview).toContain("data-product-image");
    expect(preview).toContain('data-store="Ridge Pharmacy · 4 units"');
    expect(preview).toContain('data-store="Harbour Mart · 3 units"');
    expect(preview).toContain('data-store="Eastlink Grocery · 3 units"');
    expect((preview.match(/data-store=/g) ?? []).length).toBe(3);
    expect(preview).not.toMatch(/\+\s?0|· 0 units/);
    for (const hidden of ["Pelita Singapore", "Northshore Wellness", "Online ·", "DC reserve", "Jurong", "Signal 131", "Pelita ERP", "DFI Operation", "row 12", "Calmleaf"]) {
      expect(preview).not.toContain(hidden);
    }
  });

  it("shows on ops with ops-only Signal 131, no promo or push draft, and goes live without touching other packages", async () => {
    const Ops = (await import("@/app/demo/pelita/ops/page")).default;
    const ops = html(await Ops());
    for (const sku of ["PL-20055", "PL-20068", "PL-20084", "PL-80041", "PL-20071", "PL-80053"]) expect(ops).toContain(`data-launch-sku="${sku}"`);
    expect(ops).toContain("Signal 111 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 7");
    expect(ops).toContain("Signal 123 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 10");
    expect(ops).toContain('data-signal="131"');
    expect(ops).toContain("Signal 131 · automated DFI Operation Team handoff · Evergreen Nutrition / Pelita ERP row 12");
    expect(ops).toContain('href="/pelita/product/PL-80053?preview=1"');
    expect(ops).toContain("S$18.90 incl. 9% GST (S$17.34 ex GST)");

    const rowStart = ops.indexOf('data-launch-sku="PL-80053"');
    const row = ops.slice(rowStart, ops.indexOf("</li>", rowStart));
    expect(row).toContain("Go-live 04 Dec 2026, 09:00 SGT");
    expect(row).toContain("Evergreen Nutrition");
    for (const gone of ["usual", "ntro price", "Limit", "limit", "Promo window", "data-draft-push", "Draft only", "Targeted"]) {
      expect(row).not.toContain(gone);
    }

    const published = await goLiveRoute(demoPost("https://x.test/api/demo/pelita/ops/go-live", { sku: "PL-80053" }));
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({ ok: true, sku: "PL-80053", status: "live", isLive: true, goLiveAt: GO_LIVE });
    for (const other of ["PL-20055", "PL-20068", "PL-20071", "PL-20084", "PL-80041"]) {
      expect(store.has(`kb:demo:pelita:launch:${other}`)).toBe(false);
    }

    const live = html(await productPage("PL-80053"));
    expect(live).toContain('data-pdp-state="live"');
    expect(live).toContain("S$18.90");
    expect(live).not.toContain("data-promo");
    expect(live).not.toContain("Signal 131");
    expect((live.match(/data-store=/g) ?? []).length).toBe(3);
  });
});

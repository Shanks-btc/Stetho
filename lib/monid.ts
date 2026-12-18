/**
 * Monid: Stetho's agent finds a shopping endpoint on its own (discover),
 * reads its input schema (inspect), fills the input (model or heuristics),
 * runs it and normalizes whatever comes back into parts with prices.
 */
import { chatJSON } from "./llm";

const BASE = "https://api.monid.ai/v1";

export interface Part {
  title: string;
  price?: string;
  store?: string;
  url?: string;
  rating?: string;
  image?: string;
}

export interface PartsResult {
  items: Part[];
  source: string;
  trace: string[];
  live: boolean;
}

interface DiscoverResult {
  provider: string;
  providerName?: string;
  endpoint: string;
  description?: string;
  score?: number;
  tags?: string[];
  price?: { type?: string; amount?: { value?: number; currency?: string } };
}

async function monid<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<{ status: number; data: T }> {
  const key = (process.env.MONID_API_KEY || process.env.monidapi || process.env.MONIDAPI);
  const res = await fetch(`${BASE}${path}`, {
    method: init.json ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: init.json ? JSON.stringify(init.json) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

const cache = new Map<string, { at: number; result: PartsResult }>();

export async function findParts(part: string, device = ""): Promise<PartsResult> {
  const query = [part, device].filter(Boolean).join(" ").trim();
  if (!(process.env.MONID_API_KEY || process.env.monidapi || process.env.MONIDAPI)) return searchLinks(query, ["MONID_API_KEY not set: showing store searches instead of live listings"]);
  const hit = cache.get(query);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.result;

  const trace: string[] = [];
  try {
    // 1. discover
    const disc = await monid<{ results?: DiscoverResult[] }>("/discover", {
      json: { query: "search products and prices on Amazon or online shopping", limit: 10 },
    });
    const candidates = (disc.data.results ?? []).sort((a, b) => rank(b) - rank(a));
    trace.push(`discover → ${candidates.length} endpoints`);
    if (!candidates.length) throw new Error("no shopping endpoint found");

    for (const c of candidates.slice(0, 3)) {
      // 2. inspect
      const insp = await monid<Record<string, unknown>>("/inspect", { json: { provider: c.provider, endpoint: c.endpoint } });
      const schema = findSchema(insp.data);
      trace.push(`inspect ${c.provider}${c.endpoint}`);

      // 3. fill input
      const input = (await fillWithModel(schema, query)) ?? fillHeuristic(schema, query);

      // 4. run (+ poll if async)
      let run = await monid<Record<string, unknown>>("/run", { json: { provider: c.provider, endpoint: c.endpoint, input } });
      if (run.status === 202 && run.data.runId) {
        const id = String(run.data.runId);
        for (let i = 0; i < 12; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          run = await monid(`/runs/${id}`);
          const st = String(run.data.status ?? "");
          if (["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"].includes(st)) break;
        }
      }
      const items = normalize(run.data.output).slice(0, 4);
      const cost = run.data.price as { amount?: { value?: number } } | undefined;
      trace.push(`run → ${String(run.data.status ?? run.status)}, ${items.length} items`);
      if (items.length) {
        const result: PartsResult = {
          items,
          source: `Live via Monid · ${c.providerName ?? c.provider}${c.endpoint}${cost?.amount?.value != null ? ` · $${cost.amount.value} per call` : ""}`,
          trace,
          live: true,
        };
        cache.set(query, { at: Date.now(), result });
        return result;
      }
    }
    throw new Error("endpoints returned no products");
  } catch (err) {
    trace.push(`fallback: ${(err as Error).message}`);
    return searchLinks(query, trace);
  }
}

function rank(c: DiscoverResult) {
  const text = `${c.endpoint} ${c.description ?? ""} ${(c.tags ?? []).join(" ")}`.toLowerCase();
  let s = c.score ?? 0;
  if (/amazon/.test(text)) s += 0.5;
  if (/product|shopping|ecommerce|e-commerce|price/.test(text)) s += 0.3;
  if (/review|seller|keyword research/.test(text)) s -= 0.1;
  return s;
}

function findSchema(insp: Record<string, unknown>): Record<string, unknown> {
  const keys = ["inputSchema", "input_schema", "input", "schema", "parameters"];
  for (const k of keys) {
    const v = insp[k] ?? (insp.endpoint as Record<string, unknown> | undefined)?.[k];
    if (v && typeof v === "object") return v as Record<string, unknown>;
  }
  return insp;
}

async function fillWithModel(schema: Record<string, unknown>, query: string) {
  return chatJSON<Record<string, unknown>>(
    "You fill API inputs. Reply with one JSON object only, valid for the given JSON schema. Keep results small (max 5 items). Prefer the US store.",
    `Schema: ${JSON.stringify(schema).slice(0, 4000)}\nGoal: find products to buy for: "${query}"`,
  );
}

function fillHeuristic(schema: Record<string, unknown>, query: string) {
  const props = (schema.properties as Record<string, { type?: string }>) ?? {};
  const input: Record<string, unknown> = {};
  for (const [k, def] of Object.entries(props)) {
    const lk = k.toLowerCase();
    if (/(query|search|keyword|term|^q$)/.test(lk)) input[k] = def?.type === "array" ? [query] : query;
    else if (/(max|limit|count|results)/.test(lk) && (def?.type === "integer" || def?.type === "number")) input[k] = 5;
    else if (/(country|domain|marketplace)/.test(lk) && def?.type === "string") input[k] = lk.includes("domain") ? "amazon.com" : "US";
  }
  if (!Object.keys(input).length) Object.assign(input, { query, searchTerms: [query], maxItems: 5 });
  return input;
}

function pick(o: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) if (o[k] != null && o[k] !== "") return o[k];
  return undefined;
}

function money(v: unknown): string | undefined {
  if (v == null) return undefined;
  if (typeof v === "number") return `$${v.toFixed(2)}`;
  if (typeof v === "string") return v.length < 24 ? v : undefined;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const val = pick(o, ["value", "amount", "current", "price", "raw"]);
    const cur = String(pick(o, ["currency", "symbol"]) ?? "$");
    if (typeof val === "number") return `${cur === "USD" ? "$" : cur}${val.toFixed(2)}`;
    if (typeof val === "string") return val;
  }
  return undefined;
}

export function normalize(output: unknown): Part[] {
  let list: unknown = output;
  for (let i = 0; i < 3 && list && !Array.isArray(list) && typeof list === "object"; i++) {
    const o = list as Record<string, unknown>;
    list = pick(o, ["items", "results", "products", "data", "search_results", "organic_results"]) ?? null;
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((o) => {
      const title = String(pick(o, ["title", "name", "productTitle", "product_title"]) ?? "").trim();
      const rating = pick(o, ["stars", "rating", "averageRating", "product_star_rating"]);
      return {
        title: title.length > 90 ? `${title.slice(0, 87)}…` : title,
        price: money(pick(o, ["price", "priceString", "product_price", "current_price", "finalPrice", "extracted_price"])),
        store: String(pick(o, ["store", "seller", "source", "brand"]) ?? "Amazon"),
        url: (pick(o, ["url", "link", "productUrl", "product_url"]) as string) ?? undefined,
        rating: rating != null ? `${rating}★` : undefined,
        image: (pick(o, ["thumbnailImage", "image", "thumbnail", "product_photo", "imageUrl"]) as string) ?? undefined,
      };
    })
    .filter((p) => p.title);
}

/** Honest fallback: store searches, no made-up prices. */
function searchLinks(query: string, trace: string[]): PartsResult {
  const q = encodeURIComponent(query);
  return {
    items: [
      { title: `Search Amazon: ${query}`, store: "Amazon", url: `https://www.amazon.com/s?k=${q}` },
      { title: `Compare prices on Google Shopping`, store: "Google Shopping", url: `https://www.google.com/search?tbm=shop&q=${q}` },
    ],
    source: "Store searches (live prices need Monid)",
    trace,
    live: false,
  };
}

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
    signal: AbortSignal.timeout(init.json && path === "/run" ? 25000 : 12000),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

export interface AgentResult<T> {
  items: T[];
  source: string;
  trace: string[];
  live: boolean;
  /** what the paid call cost, when Monid reports it */
  cost?: number;
}

const hasKey = () => !!(process.env.MONID_API_KEY || process.env.monidapi || process.env.MONIDAPI);
const cache = new Map<string, { at: number; result: AgentResult<unknown> }>();

/**
 * The general Monid agent: discover an endpoint for a goal, inspect its input
 * schema, fill the input (model first, heuristics as backup), run it (polling
 * async runs), and normalize the output. Tries up to three endpoints.
 */
async function agent<T>(opts: {
  key: string;
  discover: string;
  rank: (c: DiscoverResult) => number;
  goal: string;
  query: string;
  normalize: (output: unknown) => T[];
  max: number;
  fallback: (trace: string[]) => AgentResult<T>;
}): Promise<AgentResult<T>> {
  if (!hasKey()) return opts.fallback(["Monid key not set: showing searches instead of live results"]);
  const hit = cache.get(opts.key);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.result as AgentResult<T>;
  const trace: string[] = [];
  try {
    const disc = await monid<{ results?: DiscoverResult[] }>("/discover", { json: { query: opts.discover, limit: 10 } });
    const candidates = (disc.data.results ?? []).sort((a, b) => opts.rank(b) - opts.rank(a));
    trace.push(`discover “${opts.discover}” → ${candidates.length} endpoints`);
    if (!candidates.length) throw new Error("no endpoint found");
    for (const c of candidates.slice(0, 3)) {
      const insp = await monid<Record<string, unknown>>("/inspect", { json: { provider: c.provider, endpoint: c.endpoint } });
      const schema = findSchema(insp.data);
      trace.push(`inspect ${c.providerName ?? c.provider}${c.endpoint}`);
      // simple, predictable fill first when the schema has an obvious query field; the model fills anything else
      const heur = fillHeuristic(schema, opts.query);
      const obvious = hasQueryField(schema);
      let input = obvious ? heur : ((await fillWithModel(schema, opts.goal)) ?? heur);
      let run = await monid<Record<string, unknown>>("/run", { json: { provider: c.provider, endpoint: c.endpoint, input } });
      if (run.status >= 400 && run.status < 500) {
        trace.push(`run → ${run.status}, retrying with ${obvious ? "a model-filled" : "a rule-filled"} input`);
        input = obvious ? ((await fillWithModel(schema, opts.goal)) ?? heur) : heur;
        run = await monid<Record<string, unknown>>("/run", { json: { provider: c.provider, endpoint: c.endpoint, input } });
      }
      if (run.status === 202 && run.data.runId) {
        const id = String(run.data.runId);
        for (let i = 0; i < 12; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          run = await monid(`/runs/${id}`);
          const st = String(run.data.status ?? "");
          if (["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"].includes(st)) break;
        }
      }
      const items = opts.normalize(run.data.output).slice(0, opts.max);
      const price = (run.data.price as { amount?: { value?: number } } | undefined)?.amount?.value ?? c.price?.amount?.value;
      trace.push(`run → ${String(run.data.status ?? run.status).toLowerCase()}, ${items.length} results${price != null ? ` · $${price}` : ""}`);
      if (items.length) {
        const result: AgentResult<T> = {
          items,
          source: `Live via Monid · ${c.providerName ?? c.provider}${c.endpoint}${price != null ? ` · $${price} per call` : ""}`,
          trace,
          live: true,
          cost: price ?? undefined,
        };
        cache.set(opts.key, { at: Date.now(), result });
        return result;
      }
    }
    throw new Error("endpoints returned nothing usable");
  } catch (err) {
    trace.push(`fallback: ${(err as Error).message}`);
    return opts.fallback(trace);
  }
}

export type PartsResult = AgentResult<Part>;

export async function findParts(part: string, device = ""): Promise<PartsResult> {
  const query = [part, device].filter(Boolean).join(" ").trim();
  return agent<Part>({
    key: `parts:${query}`,
    discover: "search products and prices on Amazon or online shopping",
    rank,
    goal: `find products to buy for: "${query}"`,
    query,
    normalize,
    max: 4,
    fallback: (trace) => searchLinks(query, trace),
  });
}

// ── field reports: what other owners found ─────────────────────────────────
export interface Report {
  title: string;
  snippet?: string;
  url?: string;
  site?: string;
}

const SYMPTOM_PHRASE: Record<string, string> = {
  shutdown: "shuts down randomly",
  battery: "battery dies fast",
  slow: "slow freezing",
  hot: "overheating fan loud",
  crash: "blue screen crash",
  charge: "not charging",
  general: "problems",
};

export async function findReports(device: string, symptom: string): Promise<AgentResult<Report>> {
  const generic = !device || /your laptop/i.test(device);
  const phrase = SYMPTOM_PHRASE[symptom] ?? symptom;
  const query = `${generic ? "laptop" : device} ${phrase} fix`.trim();
  return agent<Report>({
    key: `reports:${query}`,
    discover: "google web search results",
    rank: rankSearch,
    goal: `web search (Google, about 5 results) for: "${query}"`,
    query,
    normalize: normalizeReports,
    max: 4,
    fallback: (trace) => forumLinks(query, trace),
  });
}

function rankSearch(c: DiscoverResult) {
  const text = `${c.endpoint} ${c.description ?? ""} ${(c.tags ?? []).join(" ")}`.toLowerCase();
  let s = c.score ?? 0;
  if (/google/.test(text)) s += 0.4;
  if (/web search|search engine|serp|organic/.test(text)) s += 0.4;
  if (/news|image|video|map|shopping|scholar|job|flight|hotel|trend|autocomplete/.test(text)) s -= 0.5;
  return s;
}

export function normalizeReports(output: unknown): Report[] {
  let list: unknown = output;
  for (let i = 0; i < 3 && list && !Array.isArray(list) && typeof list === "object"; i++) {
    const o = list as Record<string, unknown>;
    list = pick(o, ["organic_results", "organicResults", "results", "items", "data", "webPages"]) ?? null;
    if (list && !Array.isArray(list) && typeof list === "object" && "value" in (list as object)) list = (list as Record<string, unknown>).value;
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((o) => {
      const url = (pick(o, ["link", "url", "href"]) as string) ?? undefined;
      let site = String(pick(o, ["source", "displayed_link", "displayedUrl", "domain"]) ?? "");
      if (!site && url) {
        try {
          site = new URL(url).hostname.replace(/^www\./, "");
        } catch {
          /* ignore */
        }
      }
      const title = String(pick(o, ["title", "name"]) ?? "").trim();
      const snippet = String(pick(o, ["snippet", "description", "content"]) ?? "").trim();
      return {
        title: title.length > 100 ? `${title.slice(0, 97)}…` : title,
        snippet: snippet ? (snippet.length > 180 ? `${snippet.slice(0, 177)}…` : snippet) : undefined,
        url,
        site: site.replace(/^https?:\/\//, "").split(/[ ›/]/)[0] || undefined,
      };
    })
    .filter((r) => r.title && r.url && /^https?:/.test(r.url));
}

function forumLinks(query: string, trace: string[]): AgentResult<Report> {
  const q = encodeURIComponent(query);
  return {
    items: [
      { title: `Search Reddit for “${query}”`, site: "reddit.com", url: `https://www.reddit.com/search/?q=${q}` },
      { title: `Search the web for “${query}”`, site: "google.com", url: `https://www.google.com/search?q=${q}` },
    ],
    source: "Searches (live reports need Monid)",
    trace,
    live: false,
  };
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

async function fillWithModel(schema: Record<string, unknown>, goal: string) {
  return chatJSON<Record<string, unknown>>(
    "You fill API inputs. Reply with one JSON object only, valid for the given JSON schema. Keep results small (max 5 items). Prefer the US.",
    `Schema: ${JSON.stringify(schema).slice(0, 4000)}\nGoal: ${goal}`,
  );
}

function hasQueryField(schema: Record<string, unknown>) {
  const props = (schema.properties as Record<string, unknown>) ?? {};
  return Object.keys(props).some((k) => /(query|search|keyword|term|^q$)/i.test(k));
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
function searchLinks(query: string, trace: string[]): AgentResult<Part> {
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

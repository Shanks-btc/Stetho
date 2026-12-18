import { findParts } from "@/lib/monid";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const { part, device } = (await req.json().catch(() => ({}))) as { part?: string; device?: string };
  if (!part) return Response.json({ items: [], source: "", trace: ["missing part"] }, { status: 400 });
  const result = await findParts(String(part).slice(0, 120), String(device ?? "").slice(0, 80));
  return Response.json(result);
}

import { findReports } from "@/lib/monid";

export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(device: string, symptom: string) {
  const result = await findReports(device.slice(0, 80), (symptom || "general").slice(0, 40));
  return Response.json(result);
}

export async function POST(req: Request) {
  const { device, symptom } = (await req.json().catch(() => ({}))) as { device?: string; symptom?: string };
  return handle(String(device ?? ""), String(symptom ?? ""));
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  return handle(u.searchParams.get("device") ?? "", u.searchParams.get("symptom") ?? "");
}

import { SCAN_PS1 } from "@/lib/scanner-script";

export const runtime = "nodejs";

/**
 * Serves the Windows scanner with this deployment's address baked in, so
 *   irm https://<your-app>/scan.ps1 | iex
 * reads the laptop and opens Stetho with the results.
 */
export function GET(req: Request) {
  const url = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? url.host;
  const origin = `${proto}://${host}`;
  return new Response(SCAN_PS1.replaceAll("__STETHO_ORIGIN__", origin), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

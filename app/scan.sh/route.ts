import { SCAN_SH } from "@/lib/scanner-mac";

export const runtime = "nodejs";

/**
 * Serves the macOS scanner with this deployment's address baked in, so
 *   curl -fsSL https://<your-app>/scan.sh | bash
 * reads the Mac and opens Stetho with the results.
 */
export function GET(req: Request) {
  const url = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? url.host;
  return new Response(SCAN_SH.replaceAll("__STETHO_ORIGIN__", `${proto}://${host}`), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

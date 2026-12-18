/**
 * The part of a streaming patch that is made of finished statements, so the
 * client can merge each statement the moment it completes (bars move while
 * the rest of the patch is still arriving).
 */
export function completePrefix(text: string): string {
  let depth = 0;
  let inStr = false;
  let esc = false;
  let last = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "\n" && depth === 0) {
      // a line starting with "?" continues a ternary
      const next = text.slice(i + 1).match(/^\s*(\S)/);
      if (next && next[1] === "?") continue;
      if (!next && i === text.length - 1) {
        last = i + 1;
        continue;
      }
      last = i + 1;
    }
  }
  return text.slice(0, last);
}

export const REPLACE_MARK = "\u0000REPLACE\u0000";

/** Applies the server's "replace with reference" marker, if present. */
export function resolveReplace(text: string): string {
  const i = text.lastIndexOf(REPLACE_MARK);
  return i >= 0 ? text.slice(i + REPLACE_MARK.length) : text;
}

export function formatBytes(n: number) {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
}

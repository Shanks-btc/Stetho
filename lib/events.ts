/** What the screen can ask Stetho to do. Each one becomes a small patch. */
export type StethoEvent =
  | { type: "answer"; id: string; question: string; answer: string }
  | { type: "startFix"; cause: string }
  | { type: "stepsDone"; steps: string[] }
  | { type: "escalate" }
  | { type: "rescan" }
  | { type: "mode"; mode: Mode }
  | { type: "say"; text: string }
  | { type: "ask"; id: string; question: string };

export type Mode = "beginner" | "expert";

export function describeEvent(e: StethoEvent): string {
  switch (e.type) {
    case "answer":
      return `The user answered "${e.question}" with "${e.answer}" (CheckCard id ${e.id}).`;
    case "startFix":
      return `The user tapped the button to fix: ${e.cause}. Switch the screen to the fix plan.`;
    case "stepsDone":
      return `The user ticked every fix step (${e.steps.join(", ")}). Ask them to re-scan to prove the fix.`;
    case "escalate":
      return "The user wants a technician. Add a Handoff with a summary they can send.";
    case "rescan":
      return "The user re-scanned after fixing. Show the before/after comparison and the new verdict.";
    case "mode":
      return `The user switched to ${e.mode} mode. Rewrite the visible text for a ${e.mode}, keep the same structure and numbers.`;
    case "say":
      return `The user tapped "${e.text}".`;
    case "ask":
      return `The user typed a question: "${e.question}". Answer it by defining ${e.id} = Answer(...) built from their scan.`;
  }
}

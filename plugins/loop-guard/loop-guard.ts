import type { Plugin } from "@opencode/plugin";

// A small model's commonest failure is calling the same tool with the same
// arguments over and over. This counts consecutive identical calls per session
// and, once the result is also unchanged, tells the model to stop; for the
// read-only search tools it eventually refuses the call.

// Consecutive identical calls (same tool, same arguments) after which the
// tool output gets a notice appended. Only counted while the output is
// unchanged: a call that returns something new is progress and restarts the run.
const WARN_AT = 3;
// Identical calls after which the next identical call to a BLOCKABLE tool is refused.
const BLOCK_AT = 5;
// Only tools with no side effects are ever refused; repeating `shell` or `edit` may be deliberate.
const BLOCKABLE = new Set(["read", "grep", "glob"]);
// `subagent` starts child sessions, which have their own loop state.
const EXEMPT = new Set(["subagent"]);
const MAX_SESSIONS = 256;

const WARNING = `\n\n[REPEATED TOOL CALL - STOP]\nYou have made the exact same call with identical arguments ${WARN_AT} times in a row and got the same result each time, so you are making no progress. Do not repeat it. Either make a different call (another path, pattern or tool), or, if the task is done, give your final answer now.`;

// Key order must not matter: {a, b} and {b, a} are the same call.
function stable(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const rec = value as Record<string, unknown>;
  return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${stable(rec[k])}`).join(",")}}`;
}

type Run = {
  key: string;
  // Calls in the current run, counting the one in flight.
  runs: number;
  // Result of the most recent successful call of this run; undefined until one succeeds.
  output?: string;
};

const plugin: Plugin.Plugin = {
  id: "kealthas-dev.loop-guard",
  async setup(ctx) {
    const sessions = new Map<string, Run>();

    const remember = (sessionID: string, run: Run) => {
      sessions.delete(sessionID); // re-insert so the oldest session is evicted first
      sessions.set(sessionID, run);
      if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value as string);
    };

    // A new user message is a new turn; repeating a call after the user spoke is not a loop.
    await ctx.session.hook("prompt", (event) => {
      sessions.delete(event.sessionID);
    });

    await ctx.tool.hook("execute.before", (event) => {
      if (EXEMPT.has(event.tool)) return;
      const key = `${event.tool}:${stable(event.input)}`;
      const last = sessions.get(event.sessionID);
      if (!last || last.key !== key) {
        remember(event.sessionID, { key, runs: 1 });
        return;
      }
      // Counted here and not after the call, so that a read of a file that does not exist repeated forever is still a loop.
      if (last.runs >= BLOCK_AT && BLOCKABLE.has(event.tool)) {
        throw new Error(
          `Refusing to run "${event.tool}": this exact call has been made ${last.runs} times in a row without a different result, which is a loop. Stop repeating it: make a different call, or give your final answer.`,
        );
      }
      last.runs += 1;
    });

    await ctx.tool.hook("execute.after", (event) => {
      if (EXEMPT.has(event.tool) || event.status !== "completed") return;
      const run = sessions.get(event.sessionID);
      // The session moved on (or was reset) while this call ran: nothing to compare against.
      if (!run || run.key !== `${event.tool}:${stable(event.input)}`) return;
      // Compare and remember the raw result, never the one with the notice appended, or the next identical result would look like a change.
      const content = event.result.content;
      const raw = stable(content ?? event.result.output);
      if (run.output !== undefined && run.output === raw) {
        if (run.runs >= WARN_AT && content !== undefined) {
          const warned = typeof content === "string" ? content + WARNING : [...content, { type: "text" as const, text: WARNING }];
          event.result = { ...event.result, content: warned };
        }
      } else {
        run.runs = 1; // first result, or a different one: progress
      }
      run.output = raw;
    });
  },
};

export default plugin;

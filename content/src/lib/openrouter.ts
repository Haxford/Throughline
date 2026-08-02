/**
 * The generation client.
 *
 * `openai` SDK pointed at OpenRouter. Two properties matter here, and both are
 * lessons paid for in hanko:
 *
 * ── 1. Schema mode is necessary and not sufficient ───────────────────────────
 * `response_format: { type: "json_schema", strict: true }` guarantees the
 * response PARSES and matches the JSON Schema's shape. It guarantees nothing
 * about meaning. A model will happily return `{"layer": 9}` against a schema
 * that says `layer` is an integer, or `{"difficulty": "extremely hard"}` where
 * the enum is three values, if the enum is expressed loosely. So every response
 * is Zod-validated AFTER parsing, and the Zod schema — not the JSON Schema — is
 * the contract the rest of the pipeline programs against.
 *
 * ── 2. Out-of-vocabulary values are DROPPED, never coerced ───────────────────
 * The tempting repair for `{"misconception": "confuses-subnet-mask"}` when the
 * taxonomy says `subnet-mask-confusion` is a fuzzy match. Don't. The
 * misconception vocabulary is what the tutor state machine diagnoses against
 * (docs/PRD.md §5.1); a coerced code is a wrong diagnosis delivered with full
 * confidence, and it is untraceable afterwards because the record shows the
 * valid code. Dropping is visibly lossy. Coercing is invisibly wrong.
 *
 * Nothing in this module writes to the database or decides anything about
 * modes. It makes calls and returns validated objects. The runner owns whether
 * a call is allowed to happen at all.
 */
import OpenAI from "openai";
import type { z } from "zod";

export interface OpenRouterConfig {
  apiKey: string;
  model: string;
  baseURL?: string;
  referer?: string;
  title?: string;
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): OpenRouterConfig {
  const apiKey = env["OPENROUTER_API_KEY"];
  if (!apiKey) {
    throw new Error(
      "OPENROUTER_API_KEY is not set. See .env.example. Note that --dry mode makes no API " +
        "calls at all and does not need it.",
    );
  }
  // Names must match .env.example exactly — see the note in budget.ts.
  return {
    apiKey,
    model: env["OPENROUTER_MODEL"] ?? "anthropic/claude-sonnet-4.5",
    baseURL: env["OPENROUTER_BASE_URL"] ?? "https://openrouter.ai/api/v1",
    ...(env["OPENROUTER_SITE_URL"] ? { referer: env["OPENROUTER_SITE_URL"] } : {}),
    ...(env["OPENROUTER_APP_NAME"] ? { title: env["OPENROUTER_APP_NAME"] } : {}),
  };
}

export function createClient(cfg: OpenRouterConfig): OpenAI {
  return new OpenAI({
    apiKey: cfg.apiKey,
    baseURL: cfg.baseURL ?? "https://openrouter.ai/api/v1",
    // 30s is generous for a single artefact and short enough that a hung call
    // fails the run rather than stalling a 1,200-item batch overnight.
    timeout: 30_000,
    // One retry, not the SDK default of two. Retries cost money and the runner
    // records every attempt against the budget; a call failing twice is a
    // signal to stop, not to try harder.
    maxRetries: 1,
    defaultHeaders: {
      ...(cfg.referer ? { "HTTP-Referer": cfg.referer } : {}),
      ...(cfg.title ? { "X-Title": cfg.title } : {}),
    },
  });
}

export interface GenerateArgs<T> {
  client: OpenAI;
  model: string;
  system: string;
  user: string;
  /** Name for the JSON schema. Appears in provider logs; keep it descriptive. */
  schemaName: string;
  /** The JSON Schema sent to the provider. Must have `additionalProperties:
   *  false` throughout for `strict: true` to be accepted. */
  jsonSchema: Record<string, unknown>;
  /** The real contract. Applied to whatever comes back. */
  zodSchema: z.ZodType<T>;
  temperature?: number;
}

export interface GenerateResult<T> {
  data: T;
  inputTokens: number;
  outputTokens: number;
  /** OpenRouter's own cost figure when it reports one. Authoritative. */
  reportedCostUsd?: number;
  model: string;
  /** The raw string, kept so a validation failure can be shown in full. */
  raw: string;
}

export class GenerationError extends Error {
  constructor(
    message: string,
    readonly raw: string,
    readonly usage: { inputTokens: number; outputTokens: number },
  ) {
    super(message);
    this.name = "GenerationError";
  }
}

/**
 * One structured generation call.
 *
 * Throws `GenerationError` on anything that is not a valid artefact, carrying
 * the raw response and the tokens already spent — the caller must bill for a
 * failed call, because the provider does.
 */
export async function generate<T>(args: GenerateArgs<T>): Promise<GenerateResult<T>> {
  const completion = await args.client.chat.completions.create({
    model: args.model,
    messages: [
      { role: "system", content: args.system },
      { role: "user", content: args.user },
    ],
    // Near-deterministic by default. These artefacts are factual; sampling
    // variety buys nothing and costs reproducibility.
    temperature: args.temperature ?? 0.2,
    response_format: {
      type: "json_schema",
      json_schema: { name: args.schemaName, strict: true, schema: args.jsonSchema },
    },
  });

  const usage = {
    inputTokens: completion.usage?.prompt_tokens ?? 0,
    outputTokens: completion.usage?.completion_tokens ?? 0,
  };
  // OpenRouter adds `usage.cost` (USD) beyond the OpenAI shape.
  const reported = (completion.usage as { cost?: number } | undefined)?.cost;

  const raw = completion.choices[0]?.message?.content ?? "";
  if (raw.trim() === "") {
    throw new GenerationError("the model returned an empty response", raw, usage);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    // Should be impossible under strict schema mode. It is not impossible:
    // a truncated response (length cap) is valid JSON right up until it isn't.
    throw new GenerationError(
      `response was not valid JSON despite strict schema mode ` +
        `(finish_reason=${completion.choices[0]?.finish_reason ?? "unknown"}): ` +
        `${(e as Error).message}`,
      raw,
      usage,
    );
  }

  const result = args.zodSchema.safeParse(parsed);
  if (!result.success) {
    throw new GenerationError(
      `response matched the JSON schema but failed validation:\n` +
        result.error.issues
          .map((i) => `  • ${i.path.join(".") || "(root)"}: ${i.message}`)
          .join("\n"),
      raw,
      usage,
    );
  }

  return {
    data: result.data,
    ...usage,
    ...(typeof reported === "number" && reported > 0 ? { reportedCostUsd: reported } : {}),
    model: completion.model ?? args.model,
    raw,
  };
}

/**
 * Keep only the members of a fixed vocabulary, reporting what was discarded.
 *
 * The counterpart to the header's second rule. Callers get the valid subset
 * plus the dropped values, so the loss appears in the run summary and in
 * `content_provenance.verifier_results` instead of being silently absorbed.
 */
export function keepKnown<T extends string>(
  values: readonly string[],
  vocabulary: readonly T[],
): { kept: T[]; dropped: string[] } {
  const allowed = new Set<string>(vocabulary);
  const kept: T[] = [];
  const dropped: string[] = [];
  for (const v of values) {
    if (allowed.has(v)) kept.push(v as T);
    else dropped.push(v);
  }
  return { kept, dropped };
}

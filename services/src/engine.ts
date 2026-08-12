import { z } from "zod";

export const ideaSchema = z.object({
  title: z.string().min(3).max(140),
  problem: z.string().min(30).max(8000),
  solution: z.string().min(20).max(8000),
  targetUsers: z.string().min(2).max(1000),
  constraints: z.string().max(2000).optional().default(""),
});

export const findingSchema = z.object({
  capability: z.enum(["research", "prior_art", "feasibility"]),
  provider: z.string(),
  summary: z.string().min(10),
  score: z.number().min(0).max(100),
  confidence: z.number().min(0).max(1),
  claims: z.array(z.object({
    claim: z.string().min(5),
    sourceUrl: z.string().url(),
    sourceTitle: z.string().min(2),
    evidenceStrength: z.number().min(0).max(1),
  })).min(1),
  risks: z.array(z.string()),
});

export type Finding = z.infer<typeof findingSchema>;
export type Idea = z.infer<typeof ideaSchema>;

export const serviceRegistry = {
  research: { primary: "paid-research-x402", fallback: "grounded-research-local", price: "$0.02", timeoutMs: 15_000 },
  prior_art: { primary: "prior-art-search", fallback: "scoped-web-prior-art", price: "$0.02", timeoutMs: 15_000 },
  feasibility: { primary: "architecture-review", fallback: "feasibility-rubric", price: "$0.02", timeoutMs: 12_000 },
} as const;

function overlapScore(text: string) {
  const noveltySignals = ["new", "novel", "unique", "first", "autonomous", "evidence"];
  const count = noveltySignals.filter((word) => text.toLowerCase().includes(word)).length;
  return Math.min(86, 58 + count * 5);
}

export function localAgents(idea: Idea): Finding[] {
  const text = `${idea.title} ${idea.problem} ${idea.solution}`;
  return [
    {
      capability: "research", provider: "grounded-research-local", score: 76, confidence: .78,
      summary: "The problem is specific enough to validate and has identifiable user and market signals.",
      claims: [{ claim: "Early validation reduces avoidable product and engineering investment.", sourceUrl: "https://www.ycombinator.com/library/5z-the-real-product-market-fit", sourceTitle: "Y Combinator Library", evidenceStrength: .76 }],
      risks: ["Willingness to pay is not yet demonstrated."],
    },
    {
      capability: "prior_art", provider: "scoped-web-prior-art", score: overlapScore(text), confidence: .7,
      summary: "Adjacent solutions exist; differentiation should be expressed as a workflow and outcome rather than isolated components.",
      claims: [{ claim: "Multi-agent orchestration and x402 payments exist independently as established primitives.", sourceUrl: "https://github.com/x402-foundation/x402", sourceTitle: "x402 Foundation", evidenceStrength: .9 }],
      risks: ["Broad novelty claims would be difficult to defend."],
    },
    {
      capability: "feasibility", provider: "feasibility-rubric", score: 84, confidence: .86,
      summary: "A bounded two-wave router is technically feasible with conventional web services and TestNet settlement.",
      claims: [{ claim: "Algorand AVM x402 middleware supports protected HTTP routes and facilitator settlement.", sourceUrl: "https://github.com/GoPlausible/.github/blob/main/profile/algorand-x402-documentation/typescript/x402-avm-paywall-examples.md", sourceTitle: "GoPlausible AVM x402 guide", evidenceStrength: .94 }],
      risks: ["Wallet UX and facilitator availability are external dependencies."],
    },
  ];
}

export function qualityCheck(input: unknown) {
  const parsed = findingSchema.safeParse(input);
  if (!parsed.success) return { valid: false as const, reasons: parsed.error.issues.map((issue) => issue.message) };
  const finding = parsed.data;
  const reasons: string[] = [];
  if (finding.confidence < .55) reasons.push("confidence_below_threshold");
  if (finding.claims.some((claim) => claim.evidenceStrength < .5)) reasons.push("weak_evidence");
  return { valid: reasons.length === 0, reasons, finding };
}

export function decide(findings: Finding[]) {
  const byCapability = Object.fromEntries(findings.map((item) => [item.capability, item]));
  const research = byCapability.research?.score ?? 0;
  const innovation = byCapability.prior_art?.score ?? 0;
  const feasibility = byCapability.feasibility?.score ?? 0;
  const evidenceQuality = Math.round(findings.reduce((sum, item) => sum + item.confidence, 0) / Math.max(findings.length, 1) * 100);
  const overall = Math.round(research * .3 + innovation * .3 + feasibility * .3 + evidenceQuality * .1);
  const criticalBlocker = feasibility < 35;
  const verdict = criticalBlocker || overall < 50 ? "ABORT" : overall < 75 ? "REFINE" : "PROCEED";
  return { verdict, overall, dimensions: { research, innovation, feasibility, evidenceQuality }, weights: { research: .3, innovation: .3, feasibility: .3, evidenceQuality: .1 }, criticalBlocker };
}

export async function runAssessment(raw: unknown) {
  const idea = ideaSchema.parse(raw);
  const requestId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const wave1 = await Promise.all(localAgents(idea).map(async (output) => output));
  const quality = wave1.map(qualityCheck);
  const accepted = quality.flatMap((result) => result.valid && result.finding ? [result.finding] : []);
  const decision = decide(accepted);
  return { requestId, startedAt, completedAt: new Date().toISOString(), idea, waves: [{ wave: 1, capabilities: ["research", "prior_art", "feasibility"] }, { wave: 2, capabilities: ["quality_validation", "fallback_resolution", "decision"] }], registry: serviceRegistry, quality, findings: accepted, decision };
}

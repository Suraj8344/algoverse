type AgentResult = {
  agent: "Research" | "Prior Art" | "Feasibility";
  score: number;
  confidence: "Low" | "Medium" | "High";
  finding: string;
  risks: string[];
  sources: Array<{ title: string; url: string }>;
};

function clamp(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, Math.round(number))) : 50;
}

function validateAgent(input: unknown, expected: AgentResult["agent"]): AgentResult {
  const value = input as Partial<AgentResult>;
  if (value.agent !== expected || typeof value.finding !== "string" || value.finding.length < 20) throw new Error(`Invalid ${expected} result`);
  return {
    agent: expected,
    score: clamp(value.score),
    confidence: ["Low", "Medium", "High"].includes(value.confidence ?? "") ? value.confidence! : "Medium",
    finding: value.finding,
    risks: Array.isArray(value.risks) ? value.risks.filter((item): item is string => typeof item === "string").slice(0, 4) : [],
    sources: Array.isArray(value.sources) ? value.sources.filter((item) => item && typeof item.title === "string" && /^https?:\/\//.test(item.url)).slice(0, 5) : [],
  };
}

function fallbackAssessment(title: string, idea: string, targetUsers: string, reason: string) {
  const seed = Array.from(`${title}|${idea}|${targetUsers}`).reduce((sum, char, index) => (sum + char.charCodeAt(0) * (index + 3)) % 9973, 0);
  const score = (offset: number) => 48 + ((seed + offset) % 37);
  const agents: AgentResult[] = [
    { agent: "Research", score: score(7), confidence: "Low", finding: `${title} addresses the stated need for ${targetUsers || "the target users"}. Validate demand with at least 10 interviews and measure the current cost or frequency of the problem before building.`, risks: ["Demand has not yet been verified with primary users", "Market sizing requires external evidence"], sources: [] },
    { agent: "Prior Art", score: score(19), confidence: "Low", finding: `The proposed approach—${idea.slice(0, 180)}—may overlap with existing products or patents. Define the unique mechanism and run a dedicated competitor and patent search before claiming novelty.`, risks: ["Possible overlap with established solutions", "No verified patent sources were returned"], sources: [] },
    { agent: "Feasibility", score: score(31), confidence: "Medium", finding: `${title} appears testable as a small prototype. Start with one core workflow, measurable success criteria, and the lowest-cost implementation that can demonstrate user value.`, risks: ["Integration and operating costs are still unknown", "Prototype success criteria are not defined"], sources: [] },
  ];
  const evidenceQuality = 48;
  const overall = Math.round(agents[0].score * .3 + agents[1].score * .3 + agents[2].score * .3 + evidenceQuality * .1);
  return { agents, evidenceQuality, overall, verdict: agents[2].score < 35 || overall < 50 ? "ABORT" : overall < 75 ? "REFINE" : "PROCEED", model: "deterministic-fallback", degraded: true, warning: `Free AI provider unavailable: ${reason}` };
}

export async function POST(request: Request) {
  let submitted: { title?: string; idea?: string; targetUsers?: string; constraints?: string } = {};
  try {
    const body = submitted = await request.json() as { title?: string; idea?: string; targetUsers?: string; constraints?: string };
    if (!body.title?.trim() || !body.idea?.trim()) return Response.json({ error: "Title and idea are required." }, { status: 400 });
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return Response.json({ error: "OpenRouter is not configured yet." }, { status: 503 });

    const prompt = `You are a bounded innovation due-diligence system. Analyze ONLY the submitted idea. Do not reuse generic scores. Return strict JSON with keys research, priorArt, feasibility. Each value must contain: agent, score (0-100), confidence (Low|Medium|High), finding (specific to this idea), risks (array), sources (array of {title,url}). Research score means market/problem relevance. Prior Art score means novelty/differentiation (higher is more novel). Feasibility score means technical achievability. Never invent citations: include only URLs you are confident exist; otherwise use an empty sources array.\n\nTITLE: ${body.title}\nIDEA: ${body.idea}\nTARGET USERS: ${body.targetUsers ?? "Not specified"}\nCONSTRAINTS: ${body.constraints ?? "None"}`;
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(45000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "HTTP-Referer": "https://veridex-assessment-router.chilllax49.chatgpt.site", "X-Title": "Veridex" },
      body: JSON.stringify({ model: process.env.OPENROUTER_MODEL ?? "openrouter/free", messages: [{ role: "system", content: "Return valid JSON only. Be critical, specific, and evidence-conscious." }, { role: "user", content: prompt }], response_format: { type: "json_object" }, reasoning: { effort: "low", exclude: true }, temperature: 0.2, max_tokens: 4000 }),
    });
    if (!response.ok) return Response.json(fallbackAssessment(body.title, body.idea, body.targetUsers ?? "", `HTTP ${response.status}`));
    const payload = await response.json() as { model?: string; choices?: Array<{ message?: { content?: string } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return Response.json(fallbackAssessment(body.title, body.idea, body.targetUsers ?? "", "empty response"));
    const normalized = content
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    const jsonStart = normalized.indexOf("{");
    const jsonEnd = normalized.lastIndexOf("}");
    if (jsonStart < 0 || jsonEnd <= jsonStart) throw new Error("OpenRouter returned invalid JSON");
    const parsed = JSON.parse(normalized.slice(jsonStart, jsonEnd + 1)) as Record<string, unknown>;
    const agents = [validateAgent(parsed.research, "Research"), validateAgent(parsed.priorArt, "Prior Art"), validateAgent(parsed.feasibility, "Feasibility")];
    const evidenceQuality = Math.round(agents.reduce((sum, item) => sum + ({ Low: 45, Medium: 70, High: 90 }[item.confidence]) + Math.min(item.sources.length * 2, 10), 0) / agents.length);
    const overall = Math.round(agents[0].score * .3 + agents[1].score * .3 + agents[2].score * .3 + evidenceQuality * .1);
    const verdict = agents[2].score < 35 || overall < 50 ? "ABORT" : overall < 75 ? "REFINE" : "PROCEED";
    return Response.json({ agents, evidenceQuality, overall, verdict, model: payload.model ?? process.env.OPENROUTER_MODEL ?? "openrouter/free" });
  } catch (error) {
    if (submitted.title && submitted.idea) return Response.json(fallbackAssessment(submitted.title, submitted.idea, submitted.targetUsers ?? "", error instanceof Error ? error.message : "request failed"));
    return Response.json({ error: error instanceof Error ? error.message : "Assessment failed" }, { status: 502 });
  }
}

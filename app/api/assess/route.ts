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

export async function POST(request: Request) {
  try {
    const body = await request.json() as { title?: string; idea?: string; targetUsers?: string; constraints?: string };
    if (!body.title?.trim() || !body.idea?.trim()) return Response.json({ error: "Title and idea are required." }, { status: 400 });
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return Response.json({ error: "OpenRouter is not configured yet." }, { status: 503 });

    const prompt = `You are a bounded innovation due-diligence system. Analyze ONLY the submitted idea. Do not reuse generic scores. Return strict JSON with keys research, priorArt, feasibility. Each value must contain: agent, score (0-100), confidence (Low|Medium|High), finding (specific to this idea), risks (array), sources (array of {title,url}). Research score means market/problem relevance. Prior Art score means novelty/differentiation (higher is more novel). Feasibility score means technical achievability. Never invent citations: include only URLs you are confident exist; otherwise use an empty sources array.\n\nTITLE: ${body.title}\nIDEA: ${body.idea}\nTARGET USERS: ${body.targetUsers ?? "Not specified"}\nCONSTRAINTS: ${body.constraints ?? "None"}`;
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "HTTP-Referer": "https://veridex-assessment-router.chilllax49.chatgpt.site", "X-Title": "Veridex" },
      body: JSON.stringify({ model: process.env.OPENROUTER_MODEL ?? "openrouter/free", messages: [{ role: "system", content: "Return valid JSON only. Be critical, specific, and evidence-conscious." }, { role: "user", content: prompt }], response_format: { type: "json_object" }, temperature: 0.2, max_tokens: 1800 }),
    });
    if (!response.ok) throw new Error(`OpenRouter returned ${response.status}`);
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error("OpenRouter returned no analysis");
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
    return Response.json({ agents, evidenceQuality, overall, verdict, model: process.env.OPENROUTER_MODEL ?? "openrouter/free" });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Assessment failed" }, { status: 502 });
  }
}

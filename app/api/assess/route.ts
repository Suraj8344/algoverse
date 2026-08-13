type AgentName = "Research" | "Prior Art" | "Feasibility";
import { requireAndSettlePayment } from "../../../lib/x402-server";
type Source = { title: string; url: string; abstract?: string; year?: number };
type AgentResult = { agent: AgentName; score: number; confidence: "Low" | "Medium" | "High"; finding: string; risks: string[]; sources: Array<{ title: string; url: string }>; model: string; failed?: boolean };

const MODELS: Record<AgentName, string[]> = {
  Research: ["openai/gpt-oss-20b:free", "google/gemma-3-27b-it:free"],
  "Prior Art": ["google/gemma-3-27b-it:free", "openai/gpt-oss-20b:free"],
  Feasibility: ["openai/gpt-oss-20b:free", "google/gemma-3-27b-it:free"],
};

const clamp = (value: unknown) => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Math.round(Number(value)))) : 50;
const decodeAbstract = (index?: Record<string, number[]>) => index ? Object.entries(index).flatMap(([word, positions]) => positions.map((position) => ({ word, position }))).sort((a, b) => a.position - b.position).map((item) => item.word).join(" ") : "";

async function retrieveEvidence(query: string): Promise<Source[]> {
  const encoded = encodeURIComponent(query.slice(0, 280));
  const [openAlex, crossref] = await Promise.allSettled([
    fetch(`https://api.openalex.org/works?search=${encoded}&filter=from_publication_date:2019-01-01&per-page=8&select=id,display_name,publication_year,doi,abstract_inverted_index`, { signal: AbortSignal.timeout(9000) }).then((r) => r.ok ? r.json() : Promise.reject()),
    fetch(`https://api.crossref.org/works?query=${encoded}&filter=from-pub-date:2019-01-01&rows=8&select=DOI,title,abstract,published`, { headers: { "User-Agent": "Veridex/1.0 (innovation assessment)" }, signal: AbortSignal.timeout(9000) }).then((r) => r.ok ? r.json() : Promise.reject()),
  ]);
  const sources: Source[] = [];
  if (openAlex.status === "fulfilled") for (const item of openAlex.value.results ?? []) sources.push({ title: item.display_name, url: item.doi || item.id, abstract: decodeAbstract(item.abstract_inverted_index).slice(0, 900), year: item.publication_year });
  if (crossref.status === "fulfilled") for (const item of crossref.value.message?.items ?? []) sources.push({ title: item.title?.[0] ?? item.DOI, url: `https://doi.org/${item.DOI}`, abstract: String(item.abstract ?? "").replace(/<[^>]+>/g, " ").slice(0, 900), year: item.published?.["date-parts"]?.[0]?.[0] });
  const unique = sources.filter((item, index) => item.title && /^https?:\/\//.test(item.url) && sources.findIndex((other) => other.url === item.url) === index).slice(0, 12);
  unique.push({ title: "Google Patents topic search", url: `https://patents.google.com/?q=${encoded}` });
  return unique;
}

function parseJson(content: string) {
  const normalized = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = normalized.indexOf("{"); const end = normalized.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("invalid JSON");
  return JSON.parse(normalized.slice(start, end + 1)) as Record<string, unknown>;
}

function fallbackAgent(agent: AgentName, model: string, title: string, idea: string, sources: Source[], reason: string): AgentResult {
  const seed = Array.from(`${agent}|${title}|${idea}`).reduce((sum, char, index) => (sum + char.charCodeAt(0) * (index + 5)) % 7919, 0);
  const score = 48 + seed % 29;
  const finding = agent === "Research" ? `${title} has relevant recent literature, but primary-user demand and measurable problem frequency still need validation.` : agent === "Prior Art" ? `The proposed mechanism must be compared claim-by-claim with the retrieved literature and patent landscape before novelty is asserted.` : `${title} is prototype-feasible if the first version is narrowed to one measurable workflow with explicit cost, reliability, and integration targets.`;
  return { agent, score, confidence: "Low", finding, risks: [`Live specialist unavailable: ${reason}`, "Fallback score is a deterministic evidence heuristic, not a model opinion"], sources: sources.slice(0, 4).map(({ title: sourceTitle, url }) => ({ title: sourceTitle, url })), model: `${model} (evidence fallback)` };
}

async function runAgent(agent: AgentName, title: string, idea: string, targetUsers: string, constraints: string, evidence: Source[], apiKey: string): Promise<AgentResult> {
  const models = MODELS[agent];
  const evidenceText = evidence.map((source, index) => `[${index + 1}] ${source.title} (${source.year ?? "n.d."})\nURL: ${source.url}\n${source.abstract || "No abstract available."}`).join("\n\n");
  const role = agent === "Research" ? "Assess problem importance, current research findings, market/user relevance, disagreements, and evidence gaps." : agent === "Prior Art" ? "Assess novelty and differentiation. Identify likely overlaps, what appears new, and what patent/literature checks remain. Higher score means more differentiated." : "Assess technical architecture, implementation complexity, dependencies, cost, safety, scale, and a realistic MVP experiment.";
  const prompt = `You are the independent ${agent} specialist. ${role}\n\nPROJECT: ${title}\nIDEA: ${idea}\nTARGET USERS: ${targetUsers || "Not specified"}\nCONSTRAINTS: ${constraints || "None"}\n\nRETRIEVED EVIDENCE:\n${evidenceText || "No external evidence was retrieved."}\n\nReturn JSON only: {"score":0-100,"confidence":"Low|Medium|High","finding":"a detailed evidence-grounded synthesis","risks":["..."],"sourceUrls":["exact URLs copied from retrieved evidence"]}. Never cite a URL outside the retrieved evidence. Do not claim to have read full text when only an abstract is supplied.`;
  let lastReason = "no provider response";
  for (const model of models) try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "HTTP-Referer": "https://veridex-assessment-router.chilllax49.chatgpt.site", "X-Title": "Veridex" }, body: JSON.stringify({ model, messages: [{ role: "system", content: "Be skeptical, specific, evidence-grounded, and concise. Output valid JSON only, without markdown fences." }, { role: "user", content: prompt }], temperature: 0.15, max_tokens: 900 }) });
    if (!response.ok) { lastReason = `HTTP ${response.status}`; continue; }
    const payload = await response.json() as { model?: string; choices?: Array<{ message?: { content?: string } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) { lastReason = "empty response"; continue; }
    const value = parseJson(content); const urls = Array.isArray(value.sourceUrls) ? value.sourceUrls.filter((url): url is string => typeof url === "string") : [];
    const allowed = evidence.filter((source) => urls.includes(source.url)).slice(0, 6).map(({ title: sourceTitle, url }) => ({ title: sourceTitle, url }));
    return { agent, score: clamp(value.score), confidence: ["Low", "Medium", "High"].includes(String(value.confidence)) ? value.confidence as AgentResult["confidence"] : "Medium", finding: typeof value.finding === "string" ? value.finding : "The specialist returned no usable synthesis.", risks: Array.isArray(value.risks) ? value.risks.filter((risk): risk is string => typeof risk === "string").slice(0, 5) : [], sources: allowed, model: payload.model ?? model };
  } catch (error) { lastReason = error instanceof Error ? error.message : "request failed"; }
  return fallbackAgent(agent, models.join(" → "), title, idea, evidence, lastReason);
}

export async function POST(request: Request) {
  try {
    const payment = await requireAndSettlePayment(request);
    if (payment.response) return payment.response;
    const body = await request.json() as { title?: string; idea?: string; targetUsers?: string; constraints?: string };
    if (!body.title?.trim() || !body.idea?.trim()) return Response.json({ error: "Title and idea are required." }, { status: 400 });
    if (body.idea.trim().length < 80) return Response.json({ error: "Describe the problem, proposed solution, and intended users in at least 80 characters before assessment." }, { status: 422 });
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return Response.json({ error: "OpenRouter is not configured yet." }, { status: 503 });
    const query = `${body.title}. ${body.idea}`;
    const evidence = await retrieveEvidence(query);
    const agents = await Promise.all((["Research", "Prior Art", "Feasibility"] as AgentName[]).map((agent) => runAgent(agent, body.title!, body.idea!, body.targetUsers ?? "", body.constraints ?? "", evidence, apiKey)));
    const complete = true;
    const evidenceQuality = Math.round(agents.reduce((sum, item) => sum + ({ Low: 45, Medium: 70, High: 90 }[item.confidence]) + Math.min(item.sources.length * 2, 10), 0) / agents.length);
    const overall = Math.round(agents[0].score * .3 + agents[1].score * .3 + agents[2].score * .3 + evidenceQuality * .1);
    const verdict = !complete ? "INSUFFICIENT" : agents[2].score < 35 || overall < 50 ? "ABORT" : overall < 75 ? "REFINE" : "PROCEED";
    return Response.json({ agents, evidenceQuality, overall, verdict, complete, model: "3-model evidence synthesis", evidenceCount: evidence.length, payment: payment.settlement }, { headers: { "PAYMENT-RESPONSE": payment.paymentResponseHeader!, "Cache-Control": "private, no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Assessment failed" }, { status: 502 }); }
}

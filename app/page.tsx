"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { collection, deleteDoc, doc, getDocs, orderBy, query, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db, googleProvider } from "../lib/firebase";
import { x402PeraFetch } from "../lib/x402-browser";

type Stage = "idle" | "payment" | "signing" | "running" | "complete";
type AgentResult = { agent: string; score: number; confidence: string; finding: string; risks: string[]; sources: Array<{ title: string; url: string }>; model?: string };
type PaymentReceipt = { success: boolean; transaction: string; network: string; payer?: string };
type AssessmentResult = { agents: AgentResult[]; evidenceQuality: number; overall: number; verdict: string; model: string; complete?: boolean; payment?: PaymentReceipt };
type SavedAssessment = { id: string; title: string; idea: string; verdict: string; score: number; result?: AssessmentResult; createdAt?: { toDate(): Date } | string };

const historyKey = (uid: string) => `veridex-history:${uid}`;
function readLocalHistory(uid: string): SavedAssessment[] {
  try { return JSON.parse(localStorage.getItem(historyKey(uid)) ?? "[]") as SavedAssessment[]; }
  catch { return []; }
}
function writeLocalHistory(uid: string, items: SavedAssessment[]) {
  localStorage.setItem(historyKey(uid), JSON.stringify(items.slice(0, 30)));
}
function savedDate(value: SavedAssessment["createdAt"]) {
  if (typeof value === "string") return new Date(value);
  return value?.toDate ? value.toDate() : new Date();
}

const evidence = [
  { agent: "Research", score: 78, confidence: "High", finding: "Growing demand for auditable pre-development validation workflows.", source: "Semantic Scholar", color: "cyan" },
  { agent: "Prior Art", score: 64, confidence: "Medium", finding: "Adjacent orchestration tools exist, but few combine paid routing with deterministic decisioning.", source: "Google Patents", color: "violet" },
  { agent: "Feasibility", score: 84, confidence: "High", finding: "Core workflow is achievable with bounded orchestration and AVM x402 settlement.", source: "Technical analysis", color: "green" },
];

const activity = [
  ["Router", "Assessment admitted after payment verification"],
  ["Research", "Primary service returned 6 grounded claims"],
  ["Prior Art", "Fallback activated after evidence-quality check"],
  ["Feasibility", "Architecture and delivery risks scored"],
  ["Decision", "Weighted rubric applied — no LLM override"],
];

export default function Home() {
  const [stage, setStage] = useState<Stage>("idle");
  const [progress, setProgress] = useState(0);
  const [idea, setIdea] = useState("");
  const [title, setTitle] = useState("");
  const [targetUsers, setTargetUsers] = useState("");
  const [constraints, setConstraints] = useState("");
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [history, setHistory] = useState<SavedAssessment[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState(false);
  const runPanelRef = useRef<HTMLElement>(null);

  useEffect(() => onAuthStateChanged(auth, async (currentUser) => {
    setUser(currentUser);
    setAuthReady(true);
    if (currentUser) {
      try { await setDoc(doc(db, "users", currentUser.uid), {
        displayName: currentUser.displayName ?? "", email: currentUser.email ?? "",
        photoURL: currentUser.photoURL ?? "", lastSeenAt: serverTimestamp(),
      }, { merge: true }); } catch { /* Device history remains available without cloud rules. */ }
      await loadHistory(currentUser.uid);
    } else { setHistory([]); setHistoryOpen(false); }
  }), []);

  useEffect(() => {
    const fallback = window.setTimeout(() => setAuthReady(true), 1800);
    return () => window.clearTimeout(fallback);
  }, []);

  useEffect(() => {
    if (stage !== "running") return;
    const timer = window.setInterval(() => setProgress((value) => Math.min(value + (value < 60 ? 3 : 1), 92)), 250);
    return () => window.clearInterval(timer);
  }, [stage]);

  useEffect(() => {
    if (stage === "idle") return;
    const frame = window.requestAnimationFrame(() => runPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
    return () => window.cancelAnimationFrame(frame);
  }, [stage]);

  useEffect(() => {
    if (stage !== "complete" || !user || saved) return;
    const save = async () => {
      const assessmentRef = doc(collection(db, "users", user.uid, "assessments"));
      if (!result) return;
      const localItem: SavedAssessment = { id: assessmentRef.id, title, idea, verdict: result.verdict, score: result.overall, result, createdAt: new Date().toISOString() };
      const localItems = [localItem, ...readLocalHistory(user.uid).filter((item) => item.id !== localItem.id)];
      writeLocalHistory(user.uid, localItems); setHistory(localItems); setSaved(true);
      try {
        await setDoc(assessmentRef, { title, idea, targetUsers, constraints, verdict: result.verdict, score: result.overall, result, createdAt: serverTimestamp() });
        setNotice("Assessment saved to your private cloud history.");
        await loadHistory(user.uid);
      } catch { setNotice("Assessment saved on this device. Publish the supplied Firestore rules to enable account sync."); }
    };
    save().catch(() => setNotice("The report completed, but Firestore could not save it. Check your database rules."));
  }, [stage, user, saved, title, idea, targetUsers, constraints, result]);

  async function loadHistory(uid: string) {
    const localItems = readLocalHistory(uid);
    setHistory(localItems);
    try {
      const snapshot = await getDocs(query(collection(db, "users", uid, "assessments"), orderBy("createdAt", "desc")));
      const cloudItems = snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as SavedAssessment));
      const merged = [...cloudItems, ...localItems.filter((local) => !cloudItems.some((cloud) => cloud.id === local.id))];
      setHistory(merged); writeLocalHistory(uid, merged);
    } catch { /* Keep the local copy visible. */ }
  }

  async function login() {
    setNotice("");
    try { await signInWithPopup(auth, googleProvider); }
    catch (error) { setNotice(error instanceof Error ? `Google sign-in failed: ${error.message}` : "Google sign-in was cancelled or blocked. Allow pop-ups and try again."); }
  }

  async function logout() { await signOut(auth); setStage("idle"); setNotice(""); }
  function openSaved(item: SavedAssessment) { setTitle(item.title); setIdea(item.idea); setResult(item.result ?? null); setStage(item.result ? "complete" : "idle"); setSaved(true); setHistoryOpen(false); }
  async function removeSaved(id: string) {
    if (!user) return;
    try { await deleteDoc(doc(db, "users", user.uid, "assessments", id)); } catch { /* Remove local copy anyway. */ }
    const remaining = history.filter((item) => item.id !== id);
    writeLocalHistory(user.uid, remaining); setHistory(remaining);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!user) { setNotice("Sign in with Google to run and save an assessment."); login(); return; }
    if (!title.trim() || !idea.trim()) return;
    setSaved(false);
    setStage("payment");
  }

  async function approvePayment() {
    setNotice("");
    try {
      setProgress(0); setStage("signing");
      const paymentRequest = x402PeraFetch(
        "/api/assess",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, idea, targetUsers, constraints }) },
        () => setStage("running"),
      );
      const timeout = new Promise<Response>((_, reject) => window.setTimeout(() => reject(new Error("Pera did not respond. Open Pera Wallet, approve the TestNet request, then try again.")), 120000));
      const response = await Promise.race([paymentRequest, timeout]);
      const data = await response.json() as AssessmentResult & { error?: string };
      if (!response.ok) throw new Error(data.error || "Assessment failed");
      setResult(data); setProgress(100); setStage("complete");
    } catch (error) {
      setStage("payment");
      setNotice(error instanceof Error ? error.message : "Assessment failed. Please try again.");
    }
  }

  return (
    <main>
      <nav className="nav">
        <a className="brand" href="#top" aria-label="Veridex home"><span className="brand-mark">V</span><span>VERIDEX</span></a>
        <div className="nav-center"><a href="#assessment">Assessment</a><a href="#history">History</a><a href="#registry">Service registry</a><a href="#evidence">Evidence</a></div>
        <div className="nav-actions">
          <div className="network"><span className="pulse" /> ALGORAND TESTNET</div>
          {user ? <div className="account"><button className="account-button" onClick={() => setHistoryOpen(!historyOpen)}>{user.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <span>{user.displayName?.[0] ?? "U"}</span>}<b>{user.displayName?.split(" ")[0] ?? "Account"}</b><i>{history.length}</i></button><button className="signout" onClick={logout}>SIGN OUT</button></div> : <button className="google-button" onClick={login} disabled={!authReady}><span>G</span> {authReady ? "SIGN IN WITH GOOGLE" : "LOADING SIGN IN…"}</button>}
        </div>
      </nav>

      {historyOpen && user && <aside className="history-drawer" aria-label="Assessment history"><div className="history-head"><div><small>SIGNED IN AS</small><b>{user.email}</b></div><button onClick={() => setHistoryOpen(false)} aria-label="Close history">×</button></div><h2>Your assessments</h2>{history.length === 0 ? <p className="empty-history">Your completed assessments will appear here.</p> : history.map((item) => <div className="history-item" key={item.id}><button onClick={() => openSaved(item)}><b>{item.title}</b><span><em>{item.verdict}</em> · {item.score}/100</span><small>{savedDate(item.createdAt).toLocaleDateString()}</small></button><button className="delete-history" onClick={() => removeSaved(item.id)} aria-label={`Delete ${item.title}`}>×</button></div>)}</aside>}

      <section className="hero" id="top">
        <div className="eyebrow"><span>PS0404</span> ATOMIC MULTI-AGENT SERVICE ROUTER</div>
        <h1>Know if it&apos;s worth building<br /><em>before you build it.</em></h1>
        <p className="hero-copy">Autonomous due diligence procured by agents, grounded in evidence, and settled on Algorand through x402.</p>
        <div className="flow" aria-label="Product workflow">
          <div><b>01</b><span>SUBMIT IDEA</span></div><i>→</i><div><b>02</b><span>PAY WITH USDC</span></div><i>→</i><div><b>03</b><span>AGENTS INVESTIGATE</span></div><i>→</i><div><b>04</b><span>GET VERDICT</span></div>
        </div>
      </section>

      <section className="workspace" id="assessment">
        <div className="section-label"><span>01 / ASSESSMENT REQUEST</span><span className="status">● SYSTEM READY</span></div>
        <div className="workspace-grid">
          <form className="idea-form" onSubmit={submit}>
            <label>PROJECT / IDEA TITLE<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Autonomous Innovation Router" required /></label>
            <label>PROBLEM & PROPOSED SOLUTION<textarea value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Describe the problem, your proposed solution, target users, and important constraints..." minLength={80} required /></label>
            <div className="form-row"><label>TARGET USERS<input value={targetUsers} onChange={(e) => setTargetUsers(e.target.value)} placeholder="Early-stage builders" /></label><label>CONSTRAINTS<input value={constraints} onChange={(e) => setConstraints(e.target.value)} placeholder="Optional" /></label></div>
            <button className="primary" type="submit">{stage === "idle" ? "BEGIN EVIDENCE ASSESSMENT" : stage === "payment" ? "CONTINUE TO PAYMENT BELOW" : stage === "signing" ? "WAITING FOR PERA APPROVAL" : stage === "running" ? "ASSESSMENT IN PROGRESS" : "ASSESSMENT COMPLETE"} <span>↓</span></button>
            <p className="price-note">Protected by x402 · 0.10 USDC · Algorand TestNet</p>
          </form>

          <aside className="route-panel" id="registry">
            <div className="panel-head"><span>EXECUTION ROUTE</span><span>2 WAVES</span></div>
            <div className="router-node"><small>AUTONOMOUS ROUTER</small><strong>Capability planner</strong><span>Budget: 0.06 USDC</span></div>
            <div className="route-line" />
            <div className="agent-grid">
              <div><span className="agent-icon">R</span><b>Research</b><small>Primary · 0.02</small></div>
              <div><span className="agent-icon violet">I</span><b>Prior Art</b><small>Primary + fallback</small></div>
              <div><span className="agent-icon green">F</span><b>Feasibility</b><small>Primary · 0.02</small></div>
            </div>
            <div className="quality"><span>◇</span><div><b>EVIDENCE QUALITY GATE</b><small>Schema · citations · confidence · conflicts</small></div></div>
          </aside>
        </div>
      </section>

      {stage !== "idle" && (
        <section className="run-card" ref={runPanelRef} aria-live="polite">
          {stage === "payment" && <div className="payment-state"><div><span className="tag">HTTP 402 · x402</span><h2>Payment required</h2><p>Any user can pay. Click below, then let the payer scan the fresh Pera connection QR and approve exactly 0.10 TestNet USDC. The payment goes to the configured Veridex recipient and unlocks this assessment automatically.</p><button className="wallet" onClick={approvePayment}>OPEN PAYER CONNECTION <span>→</span></button></div><div className="qr-box"><b>PAYER WALLET CONNECTION</b><p>1. Click Open Payer Connection<br />2. Scan the Pera pop-up QR using the wallet that will pay<br />3. Approve the requested transaction<br />4. Keep this page open for confirmation</p><small>Do not send a separate manual transfer · ASA 10458941</small></div></div>}
          {stage === "signing" && <div className="running-state"><div className="run-top"><span>WAITING FOR PERA WALLET</span><b>PAYMENT NOT YET SIGNED</b></div><p>Open Pera Wallet on your phone and approve the TestNet transaction. Veridex will not start any agents until GoPlausible verifies and settles the signed payment.</p><button className="secondary" onClick={() => setStage("payment")}>CANCEL AND RETRY</button></div>}
          {stage === "running" && <div className="running-state"><div className="run-top"><span>ASSESSMENT IN PROGRESS</span><b>{progress}%</b></div><div className="progress"><span style={{ width: `${progress}%` }} /></div><p>{progress < 28 ? "Verifying settlement and planning capabilities…" : progress < 72 ? "Wave 1 agents collecting and validating evidence…" : "Wave 2 resolving gaps and computing deterministic verdict…"}</p></div>}
          {stage === "complete" && result && <Report title={title} result={result} />}
        </section>
      )}

      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}

      <section className="history-section" id="history">
        <div className="section-label"><span>02 / ASSESSMENT HISTORY</span><span>{user ? `${history.length} SAVED` : "ACCOUNT REQUIRED"}</span></div>
        {!authReady ? <p className="history-loading">Loading your account…</p> : !user ? <div className="history-signin"><div><h2>Your decisions, always available.</h2><p>Sign in to securely save, revisit, and manage every innovation assessment.</p></div><button className="google-button" onClick={login}><span>G</span> SIGN IN WITH GOOGLE</button></div> : history.length === 0 ? <div className="history-empty"><span>00</span><div><h2>No assessments yet</h2><p>Complete your first evidence assessment and it will be saved here automatically.</p></div><a href="#assessment">START AN ASSESSMENT ↓</a></div> : <div className="history-grid">{history.map((item, index) => <article className="history-card" key={item.id}><div className="history-card-top"><span>{String(index + 1).padStart(2, "0")}</span><em className={`history-verdict ${item.verdict.toLowerCase()}`}>{item.verdict}</em></div><h3>{item.title}</h3><p>{item.idea}</p><div className="history-score"><strong>{item.score}</strong><span>/ 100<br />OVERALL SCORE</span></div><div className="history-card-actions"><button onClick={() => openSaved(item)}>OPEN REPORT ↗</button><button onClick={() => removeSaved(item.id)} aria-label={`Delete ${item.title}`}>DELETE</button></div><small>{savedDate(item.createdAt).toLocaleString()}</small></article>)}</div>}
      </section>

      <section className="principles" id="evidence">
        <div><span>01</span><h3>Pay for outcomes</h3><p>HTTP-native x402 payments unlock a complete assessment, not raw model tokens.</p></div>
        <div><span>02</span><h3>Trust, then verify</h3><p>Every agent response passes schema, source, confidence, and contradiction checks.</p></div>
        <div><span>03</span><h3>Decision by rubric</h3><p>The verdict is calculated from declared weights and thresholds—never improvised.</p></div>
      </section>

      <footer><div className="brand"><span className="brand-mark">V</span><span>VERIDEX</span></div><p>Evidence-backed innovation decisioning.</p><span>BUILT ON ALGORAND · POWERED BY x402</span></footer>
    </main>
  );
}

function Report({ title, result }: { title: string; result: AssessmentResult }) {
  return <div className="report">
    <div className="report-head"><div><span className="tag green-tag">{result.complete === false ? "ASSESSMENT INCOMPLETE" : "ASSESSMENT COMPLETE"}</span><h2>{title}</h2><p>Prompt-specific analysis · {result.model}</p></div><div className="verdict"><small>DETERMINISTIC VERDICT</small><strong>{result.verdict}</strong><span>{result.complete === false ? "N/A" : `${result.overall} / 100`}</span></div></div>
    <div className="report-grid">
      {result.agents.map((item, index) => <article key={item.agent}><div className="score"><span className={`agent-icon ${index === 1 ? "violet" : index === 2 ? "green" : ""}`}>{item.agent[0]}</span><b>{item.score}</b></div><h3>{item.agent}</h3>{item.model && <small className="agent-model">{item.model}</small>}<p>{item.finding}</p>{item.risks.length > 0 && <p className="agent-risk"><b>Risk:</b> {item.risks[0]}</p>}<div className="evidence-meta"><span>{item.confidence} confidence</span><span>{item.sources.length} validated source{item.sources.length === 1 ? "" : "s"}</span></div>{item.sources.slice(0, 4).map((source) => <a className="source-link" key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a>)}</article>)}
    </div>
    <div className="report-lower"><div><h3>WHY THIS VERDICT</h3><p>{result.complete === false ? "At least one specialist model did not return a valid analysis. Veridex withheld the score and verdict instead of presenting fallback numbers as evidence." : `The declared rubric combines market relevance (30%), novelty (30%), feasibility (30%), and evidence quality (10%). This idea scored ${result.overall}, producing a ${result.verdict} decision.`}</p><div className="risk"><b>EVIDENCE QUALITY</b><span>{result.evidenceQuality}/100. Citations are restricted to evidence retrieved from scholarly indexes, DOI records, and the patent-search trail.</span></div></div><div className="ledger"><h3>EXECUTION SUMMARY</h3>{result.agents.map((item, index) => <div className="ledger-row" key={item.agent}><span>{index + 1}</span><p><b>{item.agent}</b><small>{item.model?.includes("(failed)") ? "Specialist unavailable · no score accepted" : `Prompt-specific output validated · score ${item.score}`}</small></p><i>{item.model?.includes("(failed)") ? "!" : "✓"}</i></div>)}<div className="ledger-row"><span>4</span><p><b>Decision</b><small>{result.complete === false ? "Withheld until all specialists complete" : "Weighted rubric applied — no model override"}</small></p><i>{result.complete === false ? "!" : "✓"}</i></div><div className="tx"><span>MODEL ROUTE</span><code>{result.model} · three free-tier requests</code></div></div></div>
    {result.payment?.success && <div className="tx"><span>SETTLED x402 PAYMENT</span><code>{result.payment.transaction} · {result.payment.network}{result.payment.payer ? ` · payer ${result.payment.payer}` : ""}</code></div>}
    <button className="secondary" onClick={() => window.print()}>EXPORT EVIDENCE REPORT</button>
  </div>;
}

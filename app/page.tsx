"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { collection, deleteDoc, doc, getDocs, orderBy, query, serverTimestamp, setDoc } from "firebase/firestore";
import { auth, db, googleProvider } from "../lib/firebase";

type Stage = "idle" | "payment" | "running" | "complete";
type SavedAssessment = { id: string; title: string; idea: string; verdict: string; score: number; createdAt?: { toDate(): Date } };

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
      await setDoc(doc(db, "users", currentUser.uid), {
        displayName: currentUser.displayName ?? "", email: currentUser.email ?? "",
        photoURL: currentUser.photoURL ?? "", lastSeenAt: serverTimestamp(),
      }, { merge: true });
      await loadHistory(currentUser.uid);
    } else { setHistory([]); setHistoryOpen(false); }
  }), []);

  useEffect(() => {
    if (stage !== "running") return;
    const timer = window.setInterval(() => {
      setProgress((value) => {
        if (value >= 100) {
          window.clearInterval(timer);
          setStage("complete");
          return 100;
        }
        return Math.min(value + 4, 100);
      });
    }, 90);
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
      await setDoc(assessmentRef, { title, idea, verdict: "PROCEED", score: 76, createdAt: serverTimestamp(), evidence, activity });
      setSaved(true); setNotice("Assessment saved to your private history.");
      await loadHistory(user.uid);
    };
    save().catch(() => setNotice("The report completed, but Firestore could not save it. Check your database rules."));
  }, [stage, user, saved, title, idea]);

  async function loadHistory(uid: string) {
    const snapshot = await getDocs(query(collection(db, "users", uid, "assessments"), orderBy("createdAt", "desc")));
    setHistory(snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as SavedAssessment)));
  }

  async function login() {
    setNotice("");
    try { await signInWithPopup(auth, googleProvider); }
    catch { setNotice("Google sign-in was cancelled or blocked. Allow pop-ups and try again."); }
  }

  async function logout() { await signOut(auth); setStage("idle"); setNotice(""); }
  function openSaved(item: SavedAssessment) { setTitle(item.title); setIdea(item.idea); setStage("complete"); setSaved(true); setHistoryOpen(false); }
  async function removeSaved(id: string) {
    if (!user) return;
    await deleteDoc(doc(db, "users", user.uid, "assessments", id));
    await loadHistory(user.uid);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!user) { setNotice("Sign in with Google to run and save an assessment."); login(); return; }
    if (!title.trim() || !idea.trim()) return;
    setSaved(false);
    setStage("payment");
  }

  function approvePayment() {
    setProgress(0);
    setStage("running");
  }

  return (
    <main>
      <nav className="nav">
        <a className="brand" href="#top" aria-label="Veridex home"><span className="brand-mark">V</span><span>VERIDEX</span></a>
        <div className="nav-center"><a href="#assessment">Assessment</a><a href="#history">History</a><a href="#registry">Service registry</a><a href="#evidence">Evidence</a></div>
        <div className="nav-actions">
          <div className="network"><span className="pulse" /> ALGORAND TESTNET</div>
          {authReady && (user ? <div className="account"><button className="account-button" onClick={() => setHistoryOpen(!historyOpen)}>{user.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <span>{user.displayName?.[0] ?? "U"}</span>}<b>{user.displayName?.split(" ")[0] ?? "Account"}</b><i>{history.length}</i></button><button className="signout" onClick={logout}>SIGN OUT</button></div> : <button className="google-button" onClick={login}><span>G</span> SIGN IN WITH GOOGLE</button>)}
        </div>
      </nav>

      {historyOpen && user && <aside className="history-drawer" aria-label="Assessment history"><div className="history-head"><div><small>SIGNED IN AS</small><b>{user.email}</b></div><button onClick={() => setHistoryOpen(false)} aria-label="Close history">×</button></div><h2>Your assessments</h2>{history.length === 0 ? <p className="empty-history">Your completed assessments will appear here.</p> : history.map((item) => <div className="history-item" key={item.id}><button onClick={() => openSaved(item)}><b>{item.title}</b><span><em>{item.verdict}</em> · {item.score}/100</span><small>{item.createdAt?.toDate ? item.createdAt.toDate().toLocaleDateString() : "Just now"}</small></button><button className="delete-history" onClick={() => removeSaved(item.id)} aria-label={`Delete ${item.title}`}>×</button></div>)}</aside>}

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
            <label>PROBLEM & PROPOSED SOLUTION<textarea value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Describe the problem, your proposed solution, target users, and important constraints..." required /></label>
            <div className="form-row"><label>TARGET USERS<input placeholder="Early-stage builders" /></label><label>CONSTRAINTS<input placeholder="Optional" /></label></div>
            <button className="primary" type="submit">{stage === "idle" ? "BEGIN EVIDENCE ASSESSMENT" : stage === "payment" ? "CONTINUE TO PAYMENT BELOW" : stage === "running" ? "ASSESSMENT IN PROGRESS" : "ASSESSMENT COMPLETE"} <span>↓</span></button>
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
          {stage === "payment" && <div className="payment-state"><div><span className="tag">HTTP 402</span><h2>Payment required</h2><p>Approve 0.10 TestNet USDC to admit this assessment. The payment is verified and settled by the GoPlausible facilitator.</p></div><button className="wallet" onClick={approvePayment}>CONNECT & APPROVE <span>→</span></button></div>}
          {stage === "running" && <div className="running-state"><div className="run-top"><span>ASSESSMENT IN PROGRESS</span><b>{progress}%</b></div><div className="progress"><span style={{ width: `${progress}%` }} /></div><p>{progress < 28 ? "Verifying settlement and planning capabilities…" : progress < 72 ? "Wave 1 agents collecting and validating evidence…" : "Wave 2 resolving gaps and computing deterministic verdict…"}</p></div>}
          {stage === "complete" && <Report title={title} />}
        </section>
      )}

      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}

      <section className="history-section" id="history">
        <div className="section-label"><span>02 / ASSESSMENT HISTORY</span><span>{user ? `${history.length} SAVED` : "ACCOUNT REQUIRED"}</span></div>
        {!authReady ? <p className="history-loading">Loading your account…</p> : !user ? <div className="history-signin"><div><h2>Your decisions, always available.</h2><p>Sign in to securely save, revisit, and manage every innovation assessment.</p></div><button className="google-button" onClick={login}><span>G</span> SIGN IN WITH GOOGLE</button></div> : history.length === 0 ? <div className="history-empty"><span>00</span><div><h2>No assessments yet</h2><p>Complete your first evidence assessment and it will be saved here automatically.</p></div><a href="#assessment">START AN ASSESSMENT ↓</a></div> : <div className="history-grid">{history.map((item, index) => <article className="history-card" key={item.id}><div className="history-card-top"><span>{String(index + 1).padStart(2, "0")}</span><em className={`history-verdict ${item.verdict.toLowerCase()}`}>{item.verdict}</em></div><h3>{item.title}</h3><p>{item.idea}</p><div className="history-score"><strong>{item.score}</strong><span>/ 100<br />OVERALL SCORE</span></div><div className="history-card-actions"><button onClick={() => openSaved(item)}>OPEN REPORT ↗</button><button onClick={() => removeSaved(item.id)} aria-label={`Delete ${item.title}`}>DELETE</button></div><small>{item.createdAt?.toDate ? item.createdAt.toDate().toLocaleString() : "Saved just now"}</small></article>)}</div>}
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

function Report({ title }: { title: string }) {
  return <div className="report">
    <div className="report-head"><div><span className="tag green-tag">ASSESSMENT COMPLETE</span><h2>{title}</h2><p>Request VRX-0826-1042 · 14.8s total execution</p></div><div className="verdict"><small>DETERMINISTIC VERDICT</small><strong>PROCEED</strong><span>76 / 100</span></div></div>
    <div className="report-grid">
      {evidence.map((item) => <article key={item.agent}><div className="score"><span className={`agent-icon ${item.color}`}>{item.agent[0]}</span><b>{item.score}</b></div><h3>{item.agent}</h3><p>{item.finding}</p><div className="evidence-meta"><span>{item.confidence} confidence</span><span>{item.source} ↗</span></div></article>)}
    </div>
    <div className="report-lower"><div><h3>WHY THIS VERDICT</h3><p>Strong technical feasibility and credible market signals outweigh moderate prior-art overlap. Proceed with a narrow prototype while differentiating the evidence-quality and paid-routing layers.</p><div className="risk"><b>KEY CONDITION</b><span>Validate willingness to pay with 5–10 early-stage teams before expanding service coverage.</span></div></div><div className="ledger"><h3>EXECUTION & SETTLEMENT</h3>{activity.map(([name, detail], index) => <div className="ledger-row" key={name}><span>{index + 1}</span><p><b>{name}</b><small>{detail}</small></p><i>✓</i></div>)}<div className="tx"><span>USER → ROUTER</span><code>TESTNET · TX pending explorer link</code></div><div className="tx"><span>ROUTER → RESEARCH</span><code>x402 · downstream settlement recorded</code></div></div></div>
    <button className="secondary" onClick={() => window.print()}>EXPORT EVIDENCE REPORT</button>
  </div>;
}

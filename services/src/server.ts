import "dotenv/config";
import cors from "cors";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactAvmScheme } from "@x402/avm/exact/server";
import { createPaywall, avmPaywall } from "@x402/paywall";
import { runAssessment, localAgents, ideaSchema, serviceRegistry } from "./engine.ts";

const app = express();
const port = Number(process.env.PORT ?? 4021);
const facilitatorUrl = process.env.FACILITATOR_URL ?? "https://facilitator.goplausible.xyz";
const routerPayTo = process.env.ROUTER_PAY_TO;
const specialistPayTo = process.env.SPECIALIST_PAY_TO;
const asset = process.env.USDC_ASSET_ID ?? "10458941";
const network = "algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=";

app.use(cors({ origin: true, exposedHeaders: ["PAYMENT-REQUIRED", "PAYMENT-RESPONSE"] }));
app.use(express.json({ limit: "64kb" }));

app.get("/health", (_req, res) => res.json({ status: "ok", network: "algorand-testnet", facilitatorUrl, paymentConfigured: Boolean(routerPayTo && specialistPayTo) }));
app.get("/api/registry", (_req, res) => res.json(serviceRegistry));

if (routerPayTo && specialistPayTo) {
  const paywall = createPaywall().withNetwork(avmPaywall).withConfig({ appName: "Veridex", testnet: true }).build();
  const facilitator = new HTTPFacilitatorClient({ url: facilitatorUrl });
  const resourceServer = new x402ResourceServer(facilitator).register("algorand:*", new ExactAvmScheme());
  app.use(paymentMiddleware({
    "/api/assess": { accepts: { scheme: "exact", network, extra: { asset }, payTo: routerPayTo, price: process.env.ASSESSMENT_PRICE ?? "$0.10", maxTimeoutSeconds: 300 }, description: "Evidence-backed innovation assessment", mimeType: "application/json" },
    "/api/specialists/research": { accepts: { scheme: "exact", network, extra: { asset }, payTo: specialistPayTo, price: process.env.SPECIALIST_PRICE ?? "$0.02", maxTimeoutSeconds: 180 }, description: "Grounded research specialist service", mimeType: "application/json" },
  }, resourceServer, { testnet: true }, paywall));
} else {
  console.warn("[x402] Payment routes are in local demo mode. Set ROUTER_PAY_TO and SPECIALIST_PAY_TO to enable real 402 settlement.");
}

app.post("/api/specialists/research", (req, res) => {
  const idea = ideaSchema.parse(req.body);
  res.json({ result: localAgents(idea)[0], payment: { network: "algorand-testnet", settled: Boolean(routerPayTo && specialistPayTo) } });
});

app.post("/api/assess", async (req, res, next) => {
  try {
    const report = await runAssessment(req.body);
    res.json({ ...report, payment: { protocol: "x402", facilitator: facilitatorUrl, network: "algorand-testnet", asset, userToRouter: routerPayTo ? "verified-by-middleware" : "demo-mode", routerToSpecialist: process.env.DOWNSTREAM_PAYMENT_SIGNATURE ? "payment-proof-supplied" : "demo-mode" } });
  } catch (error) { next(error); }
});

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : "Unknown error";
  res.status(400).json({ error: "assessment_failed", message });
});

app.listen(port, () => console.log(`Veridex router listening on http://localhost:${port}`));

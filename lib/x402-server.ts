import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { encodePaymentRequiredHeader, encodePaymentResponseHeader, decodePaymentSignatureHeader } from "@x402/core/http";
import { ExactAvmScheme } from "@x402/avm/exact/server";
import { USDC_TESTNET_ASA_ID, isValidAlgorandAddress } from "@x402/avm";
import type { Network } from "@x402/core/types";

// GoPlausible currently advertises the full TestNet genesis hash in /supported.
export const X402_NETWORK = "algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=" as Network;
export const X402_ASSET = USDC_TESTNET_ASA_ID;
export const X402_AMOUNT = "100000";

let initialized: Promise<x402ResourceServer> | undefined;
export function getX402Server() {
  if (!initialized) initialized = (async () => {
    const facilitatorUrl = process.env.FACILITATOR_URL || "https://facilitator.goplausible.xyz";
    const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: facilitatorUrl, timeoutMs: 20000 }));
    server.register(X402_NETWORK, new ExactAvmScheme());
    await server.initialize();
    return server;
  })();
  return initialized;
}

export async function paymentRequirements(request: Request) {
  const payTo = process.env.ALGORAND_PAYTO_ADDRESS;
  if (!payTo || !isValidAlgorandAddress(payTo)) throw new Error("ALGORAND_PAYTO_ADDRESS is missing or invalid");
  const server = await getX402Server();
  const accepts = await server.buildPaymentRequirements({
    scheme: "exact", network: X402_NETWORK, payTo, price: "$0.10",
    extra: { asset: X402_ASSET },
  });
  const resource = { url: request.url, description: "Veridex evidence assessment", mimeType: "application/json" };
  return { server, accepts, resource };
}

export async function requireAndSettlePayment(request: Request) {
  const { server, accepts, resource } = await paymentRequirements(request);
  const signature = request.headers.get("payment-signature");
  if (!signature) {
    const required = await server.createPaymentRequiredResponse(accepts, resource);
    return { response: Response.json(required, { status: 402, headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(required), "Cache-Control": "private, no-store" } }) };
  }
  let payload;
  try { payload = decodePaymentSignatureHeader(signature); }
  catch { return { response: Response.json({ error: "Malformed x402 payment proof." }, { status: 402 }) }; }
  const requirements = server.findMatchingRequirements(accepts, payload);
  if (!requirements) return { response: Response.json({ error: "Payment proof does not match this assessment price, network, asset, or recipient." }, { status: 402 }) };
  const verification = await server.verifyPayment(payload, requirements);
  if (!(verification as { isValid?: boolean }).isValid) return { response: Response.json({ error: (verification as { invalidReason?: string }).invalidReason || "Payment verification failed." }, { status: 402 }) };
  const settlement = await server.settlePayment(payload, requirements);
  if (!settlement.success) return { response: Response.json({ error: settlement.errorReason || "Payment settlement failed." }, { status: 402 }) };
  return { settlement, paymentResponseHeader: encodePaymentResponseHeader(settlement) };
}

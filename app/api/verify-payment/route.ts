const PAYTO = "EUQKDE44SYND6VZXDGZLEYQJOSHDMLGMP3WP6L5ORIUWPCU6RTOBJ355KY";
const USDC_TESTNET_ASSET = 10458941;

export async function POST(request: Request) {
  const { txId } = await request.json() as { txId?: string };
  const id = txId?.trim();
  if (!id || !/^[A-Z2-7]{52}$/i.test(id)) return Response.json({ error: "Enter a valid 52-character Algorand transaction ID." }, { status: 400 });
  const response = await fetch(`https://testnet-idx.algonode.cloud/v2/transactions/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(10000) });
  if (response.status === 404) return Response.json({ error: "Payment is not confirmed on Algorand TestNet yet. Wait a few seconds and retry." }, { status: 402 });
  if (!response.ok) return Response.json({ error: "Could not verify the transaction. Please retry." }, { status: 502 });
  const payload = await response.json() as { transaction?: { "confirmed-round"?: number; "asset-transfer-transaction"?: { receiver?: string; amount?: number; "asset-id"?: number } } };
  const txn = payload.transaction; const transfer = txn?.["asset-transfer-transaction"];
  if (!txn?.["confirmed-round"] || transfer?.receiver !== PAYTO || transfer?.["asset-id"] !== USDC_TESTNET_ASSET || (transfer?.amount ?? 0) < 100000) {
    return Response.json({ error: "This transaction is not a confirmed 0.10 TestNet USDC payment to Veridex." }, { status: 402 });
  }
  return Response.json({ verified: true, txId: id, confirmedRound: txn["confirmed-round"] });
}

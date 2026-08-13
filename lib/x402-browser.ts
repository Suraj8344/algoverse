import { PeraWalletConnect } from "@perawallet/connect";
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactAvmScheme } from "@x402/avm";
import type { Network } from "@x402/core/types";
import { decodeUnsignedTransaction } from "algosdk";

let pera: PeraWalletConnect | undefined;
function newWallet() {
  return new PeraWalletConnect({ chainId: 416002, shouldShowSignTxnToast: true, singleAccount: true });
}

export async function x402PeraFetch(input: RequestInfo | URL, init?: RequestInit, onPaymentSigned?: () => void) {
  // Always start the payment from a visible, fresh connection flow. A cached
  // WalletConnect session can still contain an account after the phone-side
  // session has expired, which otherwise leaves signing waiting forever with
  // no QR/modal for the user to recover from.
  if (pera) await pera.disconnect().catch(() => undefined);
  const connector = newWallet();
  pera = connector;
  const accounts = await connector.connect();
  if (!accounts.length) throw new Error("No Pera TestNet account was selected.");
  const address = accounts[0];
  const signer = {
    address,
    async signTransactions(txns: Uint8Array[], indexesToSign?: number[]) {
      const indexes = indexesToSign ?? txns.map((_, index) => index);
      const group = txns.map((bytes, index) => ({ txn: decodeUnsignedTransaction(bytes), signers: indexes.includes(index) ? [address] : [] }));
      const signed = await connector.signTransaction([group], address);
      onPaymentSigned?.();
      let cursor = 0;
      return txns.map((_, index) => indexes.includes(index) ? signed[cursor++] : null);
    },
  };
  const facilitatorTestnet = "algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=" as Network;
  const client = new x402Client().register(facilitatorTestnet, new ExactAvmScheme(signer, { algodUrl: "https://testnet-api.algonode.cloud" }));
  return wrapFetchWithPayment(fetch, client)(input, init);
}

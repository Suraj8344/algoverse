import QRCode from "qrcode";

const PAYTO = "EUQKDE44SYND6VZXDGZLEYQJOSHDMLGMP3WP6L5ORIUWPCU6RTOBJ355KY";
const USDC_TESTNET_ASSET = "10458941";

export async function GET() {
  const uri = `algorand://${PAYTO}?amount=100000&asset=${USDC_TESTNET_ASSET}&label=Veridex&note=Veridex%20assessment`;
  const png = await QRCode.toBuffer(uri, { width: 520, margin: 2, errorCorrectionLevel: "M" });
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" } });
}

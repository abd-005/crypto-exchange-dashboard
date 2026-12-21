import Trade from "../page";

export const instant = false;

type Props = { params: Promise<{ pair: string }> };

function parsePair(pair: string): string {
  const raw = decodeURIComponent(pair).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!raw) return "BTC";
  if (raw.endsWith("USDT")) return raw.slice(0, -4) || "BTC";
  if (raw.endsWith("USD")) return raw.slice(0, -3) || "BTC";
  return raw;
}

export default async function TradePairPage({ params }: Props) {
  const { pair } = await params;
  return <Trade key={pair} initialSymbol={parsePair(pair)} />;
}

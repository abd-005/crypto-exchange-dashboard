import TokenDetail from "./TokenDetail";
import { COINS } from "@/lib/markets";

export function generateStaticParams() {
  return COINS.map((c) => ({ token: c.symbol.toLowerCase() }));
}

export default async function TokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TokenDetail token={token} />;
}

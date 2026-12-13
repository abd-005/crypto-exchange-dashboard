export async function GET() {
  try {
    const res = await fetch("https://api.alternative.me/fng/?limit=1", { next: { revalidate: 3600 } });
    if (!res.ok) throw new Error(`fng ${res.status}`);
    const { data } = await res.json();
    const value = Number(data?.[0]?.value);
    if (!Number.isFinite(value)) throw new Error("fng: bad payload");
    return Response.json({ value, label: String(data[0].value_classification) });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Sentiment unavailable" }, { status: 503 });
  }
}

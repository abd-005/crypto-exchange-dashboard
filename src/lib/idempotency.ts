export function newIdempotencyKey(): string {
  // Works in modern browsers and Node 19+.
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") {
    return c.randomUUID();
  }
  // Fallback: RFC4122 v4-shaped random string (no secrets/service keys involved).
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type RpcClient = {
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
};

// Calls a money RPC with an idempotency key. The server stores the first result
// for (user, rpc, key) and returns it on duplicates without re-applying effects.
// Pass the same `key` when retrying the same logical action; generate a new key
// for each new user-initiated action.
export async function rpcWithIdem<T = unknown>(
  client: RpcClient,
  fn: string,
  args: Record<string, unknown> = {},
  key: string = newIdempotencyKey(),
): Promise<{ data: T | null; error: unknown; key: string }> {
  const { data, error } = await client.rpc(fn, { ...args, p_idem: key });
  return { data: (data as T | null) ?? null, error, key };
}

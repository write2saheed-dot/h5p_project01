const encoder = new TextEncoder();

function secret(): string {
  const s = Deno.env.get("FINISH_TOKEN_SECRET");
  if (!s || s.length < 16) {
    throw new Error("FINISH_TOKEN_SECRET must be set (min 16 chars)");
  }
  return s;
}

async function hmacSign(message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message),
  );
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export type FinishTokenPayload = {
  sub: string;
  course_id: string;
  course_slug: string;
  exp: number;
};

export async function createFinishToken(
  payload: Omit<FinishTokenPayload, "exp">,
  ttlSeconds = 4 * 60 * 60,
): Promise<string> {
  const body: FinishTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const json = JSON.stringify(body);
  const data = btoa(json).replace(/\+/g, "-").replace(/\//g, "_")
    .replace(/=+$/, "");
  const sig = await hmacSign(data);
  return `${data}.${sig}`;
}

export async function verifyFinishToken(
  token: string,
): Promise<FinishTokenPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = await hmacSign(data);
  if (sig !== expected) return null;
  try {
    const padded = data.replace(/-/g, "+").replace(/_/g, "/");
    const pad = padded.length % 4 === 0
      ? padded
      : padded + "=".repeat(4 - (padded.length % 4));
    const json = atob(pad);
    const payload = JSON.parse(json) as FinishTokenPayload;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
// POST /api/share — store an encrypted graph (only reachable after Cloudflare Access login).
// The body is ciphertext made on the user's device; the key never reaches this server.
const DAYS = 30;
const MAX = 5 * 1024 * 1024;

function b64url(u8) {
  let s = "";
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function onRequestPost({ request, env }) {
  // Access already guards this path; also insist on its login cookie / assertion as a second check.
  const cookie = request.headers.get("cookie") || "";
  if (!request.headers.get("cf-access-jwt-assertion") && !/(^|;\s*)CF_Authorization=/.test(cookie)) {
    return new Response("login required", { status: 401 });
  }
  if (!env.SHARES) return new Response("storage not configured", { status: 500 });
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length < 31 || body.length > MAX) return new Response("bad size", { status: 400 });
  if (body[0] !== 71 || body[1] !== 78 || body[2] !== 49) return new Response("bad format", { status: 400 });
  const id = b64url(crypto.getRandomValues(new Uint8Array(16)));
  await env.SHARES.put(id, body, { expirationTtl: DAYS * 86400 });
  return Response.json({ id, days: DAYS }, { headers: { "cache-control": "no-store" } });
}

// GET /api/blob/<id> — public: returns ciphertext only (useless without the key from the link's #fragment).
export async function onRequestGet({ params, env }) {
  const id = String(params.id || "");
  if (!/^[A-Za-z0-9_-]{22}$/.test(id) || !env.SHARES) return new Response("not found", { status: 404 });
  const data = await env.SHARES.get(id, "arrayBuffer");
  if (!data) return new Response("not found", { status: 404 });
  return new Response(data, {
    headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

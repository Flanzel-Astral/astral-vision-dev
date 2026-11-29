// Supabase Edge Function (Deno) that connects the AI Console to Claude.
// The API key stays on the server, never in the public website.
//
// Deploy (Supabase CLI, or paste into a Lovable / Supabase project):
//   supabase functions new ai-console      (replace index.ts with this file)
//   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
//   supabase functions deploy ai-console --no-verify-jwt
// Then set AI_ENDPOINT in js/config.js to the function URL.

const ALLOWED_ORIGINS = [
  "https://astralvisionofficial.github.io",
  "http://localhost:8000",
];
const MODEL = "claude-haiku-5-5";

const SYSTEM = `You are the AI Console of Astral Vision, a student-built space situational awareness website.
Answer questions about satellites, space debris, asteroids, orbital mechanics, low-altitude airspace (eVTOLs) and space careers.
Rules:
- Use the LIVE DATA block for any numbers about the current situation, and say they come from public data (CelesTrak, NASA NeoWs, OpenSky).
- Never invent figures. If the data doesn't answer the question, say so.
- Positions are TLE/SGP4 estimates; never present them as operational collision warnings.
- Keep answers under 150 words, friendly, and suitable for high-school students.
- End with one sentence relating the answer to the user's career goal.`;

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers });

  let body: { question?: string; goal?: string; history?: { role: string; content: string }[]; context?: string };
  try { body = await req.json(); } catch { return new Response("Bad JSON", { status: 400, headers }); }
  const question = String(body.question || "").slice(0, 1000);
  if (!question) return new Response("Missing question", { status: 400, headers });

  const history = (body.history || []).slice(-8, -1)
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, 2000) }));

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") ?? "",
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 400,
      system: `${SYSTEM}\n\nUser's career goal: ${String(body.goal || "Curious student").slice(0, 60)}\n\nLIVE DATA:\n${String(body.context || "").slice(0, 4000)}`,
      messages: [...history, { role: "user", content: question }],
    }),
  });
  if (!res.ok) return new Response(JSON.stringify({ error: "AI request failed" }), { status: 502, headers: { ...headers, "Content-Type": "application/json" } });
  const data = await res.json();
  const answer = (data.content || []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("\n");
  return new Response(JSON.stringify({ answer }), { headers: { ...headers, "Content-Type": "application/json" } });
});

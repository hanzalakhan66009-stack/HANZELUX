const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "null",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function supabaseRequest(path: string, serviceKey: string) {
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/${path}`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (!response.ok) throw new Error(`Marketplace data request failed (${response.status})`);
  return response.json();
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const allowedOrigin = Deno.env.get("APP_ORIGIN");
  if (allowedOrigin && request.headers.get("Origin") && request.headers.get("Origin") !== allowedOrigin) {
    return json({ error: "This app origin is not allowed." }, 403);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const openAiKey = Deno.env.get("OPENAI_API_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !openAiKey) {
    return json({ error: "AI assistant is not configured on the server." }, 503);
  }

  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in as the marketplace owner to use HANZELUX AI." }, 401);
  const identity = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  });
  if (!identity.ok) return json({ error: "Your session is invalid or expired." }, 401);
  const user = await identity.json();

  const profileResponse = await fetch(
    `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=role&limit=1`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
  );
  const profile = profileResponse.ok ? await profileResponse.json() : [];
  if (profile[0]?.role !== "owner") return json({ error: "HANZELUX AI is restricted to the marketplace owner." }, 403);

  const contentLength = Number(request.headers.get("Content-Length") ?? "0");
  if (contentLength > 8192) return json({ error: "Request is too large." }, 413);
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "Send a JSON request." }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ error: "Send a JSON object." }, 400);
  }
  const input = payload as { intent?: unknown; question?: unknown };
  const intents = new Set(["sales_summary", "low_stock", "recent_orders", "seller_applications"]);
  if (typeof input.intent !== "string" || !intents.has(input.intent) || typeof input.question !== "string" ||
      input.question.trim().length < 1 || input.question.length > 1000) {
    return json({ error: "Choose a supported report and provide a question of at most 1,000 characters." }, 400);
  }
  const intent = input.intent;
  const question = input.question.trim();

  try {
    let report: unknown;
    switch (intent) {
      case "sales_summary":
        report = await supabaseRequest(
          "orders?select=id,order_number,status,subtotal,shipping_amount,created_at&order=created_at.desc&limit=500",
          serviceKey,
        );
        break;
      case "low_stock":
        report = await supabaseRequest(
          "products?select=id,name,stock,status,seller_id&status=eq.approved&stock=lte.5&order=stock.asc&limit=100",
          serviceKey,
        );
        break;
      case "recent_orders":
        report = await supabaseRequest(
          "orders?select=order_number,status,subtotal,created_at,order_items(product_name,quantity,unit_price)&order=created_at.desc&limit=50",
          serviceKey,
        );
        break;
      case "seller_applications":
        report = await supabaseRequest(
          "seller_requests?select=store_name,description,status,created_at&status=eq.pending&order=created_at.asc&limit=100",
          serviceKey,
        );
        break;
    }

    const completion = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content: "You are HANZELUX AI, a read-only business reporting assistant. Answer only from the supplied marketplace report. If the report does not contain enough information, say so. Never claim to have changed data, approved applications, changed prices, or taken any action. Currency is PKR.",
          },
          {
            role: "user",
            content: `Question: ${question}\n\nMarketplace report data:\n${JSON.stringify(report)}`,
          },
        ],
      }),
    });
    const result = await completion.json();
    if (!completion.ok) return json({ error: "The AI provider could not complete this request." }, 502);
    return json({ answer: result.choices?.[0]?.message?.content ?? "No answer was returned." });
  } catch (error) {
    console.error("HANZELUX AI request failed:", error);
    return json({ error: "The report could not be generated. Try again later." }, 500);
  }
});

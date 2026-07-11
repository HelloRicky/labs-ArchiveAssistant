export async function handler() {
  const configured = Boolean(process.env.AI_BASE_URL && process.env.AI_API_KEY && process.env.AI_MODEL);
  const provider = (process.env.AI_PROVIDER || "openai-compatible").trim().toLowerCase();
  return json(200, { configured, provider: configured ? provider : null });
}

function json(statusCode, payload) {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    body: JSON.stringify(payload),
  };
}

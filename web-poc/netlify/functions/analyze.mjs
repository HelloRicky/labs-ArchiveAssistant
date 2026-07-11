import { lookup } from "node:dns/promises";

const TOPIC_IDS = new Set(["officials", "treasury", "rites", "military", "justice", "works"]);
const TYPE_IDS = new Set(["WEB_ARTICLE", "NOTE", "DOCUMENT"]);

export async function handler(event) {
  try {
    const body = JSON.parse(event.body || "{}");
    const result = await analyze(body);
    return json(200, result);
  } catch (error) {
    return json(error.statusCode || 500, { error: error.message || "服务暂时不可用" });
  }
}

async function analyze(body) {
  if (!body || !["url", "text"].includes(body.sourceType) || typeof body.source !== "string") {
    throw httpError(400, "请提供网页链接或文字内容");
  }
  const source = body.source.trim();
  if (!source) throw httpError(400, "内容不能为空");
  if (source.length > 50_000) throw httpError(400, "POC 单次最多处理 50,000 个字符");

  const material = body.sourceType === "url" ? await fetchWebPage(source) : textMaterial(source);
  const result = isModelConfigured() ? await modelSummarize(material) : demoSummarize(material);
  return { ...result, isDemo: !isModelConfigured() };
}

function textMaterial(source) {
  return { sourceUrl: "", sourceTitle: "手动收录的文字", originalText: source, modelText: source.slice(0, 14_000), contentType: "NOTE" };
}

async function fetchWebPage(rawUrl) {
  let current = validateExternalUrl(rawUrl);
  let response;
  for (let redirects = 0; redirects < 4; redirects += 1) {
    await ensurePublicHost(current.hostname);
    response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
      headers: { "user-agent": "ArchiveAssistantPOC/0.1 (+Netlify Function)", accept: "text/html,text/plain;q=0.9" },
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get("location");
    if (!location) throw httpError(422, "网页重定向地址无效");
    current = validateExternalUrl(new URL(location, current).toString());
  }
  if (!response?.ok) throw httpError(422, `网页无法读取（HTTP ${response?.status || "未知"}）`);
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html") && !contentType.includes("text/plain")) throw httpError(422, "POC 目前只支持可公开读取的网页或纯文本链接");
  const html = await response.text();
  if (html.length > 2_000_000) throw httpError(422, "网页内容过大，请改为粘贴关键文字");
  const extracted = extractPageText(html);
  if (extracted.text.length < 80) throw httpError(422, "未能从网页提取足够正文；它可能需要登录或限制访问");
  return { sourceUrl: current.toString(), sourceTitle: extracted.title || current.hostname, originalText: extracted.text.slice(0, 24_000), modelText: extracted.text.slice(0, 14_000), contentType: "WEB_ARTICLE" };
}

function validateExternalUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw httpError(400, "请输入完整的 http 或 https 网页链接"); }
  if (!/^https?:$/.test(url.protocol) || !url.hostname || isBlockedHostname(url.hostname)) throw httpError(400, "只支持公开的 http 或 https 网页链接");
  return url;
}

async function ensurePublicHost(hostname) {
  if (isBlockedHostname(hostname)) throw httpError(400, "不允许读取本机或内网地址");
  let addresses;
  try { addresses = await lookup(hostname, { all: true, verbatim: true }); } catch { throw httpError(422, "无法解析网页域名"); }
  if (!addresses.length || addresses.some((entry) => isPrivateIp(entry.address))) throw httpError(400, "不允许读取解析到内网的地址");
}

function isBlockedHostname(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || isPrivateIp(host);
}

function isPrivateIp(ip) {
  if (ip.includes(":")) return ip === "::1" || ip === "::" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd");
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function extractPageText(html) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeEntities(stripTags(titleMatch?.[1] || "")).replace(/\s+/g, " ").trim();
  const withoutNoise = html.replace(/<(script|style|svg|noscript|iframe|nav|footer|header)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  return { title: title.slice(0, 180), text: decodeEntities(stripTags(withoutNoise)).replace(/\s+/g, " ").trim() };
}

function stripTags(value) { return value.replace(/<[^>]+>/g, " "); }
function decodeEntities(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|quot|amp|lt|gt|nbsp);/gi, (_, entity) => {
    const key = entity.toLowerCase();
    if (key === "quot") return '"'; if (key === "amp") return "&"; if (key === "lt") return "<"; if (key === "gt") return ">"; if (key === "nbsp") return " ";
    const code = key.startsWith("#x") ? Number.parseInt(key.slice(2), 16) : Number.parseInt(key.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : _;
  });
}

function isModelConfigured() { return Boolean(process.env.AI_BASE_URL && process.env.AI_API_KEY && process.env.AI_MODEL); }
function aiProvider() { return (process.env.AI_PROVIDER || "openai-compatible").trim().toLowerCase(); }

async function modelSummarize(material) {
  const baseUrl = process.env.AI_BASE_URL.replace(/\/$/, "");
  const prompt = `你是“聚合拾遗”的资料归档员。请仅依据给出的资料，为个人知识库拟定一条中文归档记录。\n返回严格 JSON，不要 Markdown：\n{"title":"不超过30字","summary":"不超过110字","topicId":"officials|treasury|rites|military|justice|works","contentType":"WEB_ARTICLE|NOTE|DOCUMENT","confidence":0到1的小数,"reason":"不超过60字的分类依据"}\n六部含义：officials=人物、组织、职业和人事；treasury=金钱、商业、资产、预算；rites=文化、教育、规范、活动；military=安全、战略、技术竞争；justice=法律、合规、风险、审计；works=工程、产品、设计、科研和工具。\n资料来源标题：${material.sourceTitle}\n资料内容：\n${material.modelText}`;
  const content = aiProvider() === "anthropic"
    ? await sendAnthropicRequest(baseUrl, prompt)
    : await sendOpenAiCompatibleRequest(baseUrl, prompt);
  let result;
  try { result = JSON.parse(extractJsonObject(content)); } catch { throw httpError(502, "在线模型返回格式无法解析"); }
  return normalizeModelResult(result, material);
}

async function sendOpenAiCompatibleRequest(baseUrl, prompt) {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(40_000),
    headers: { authorization: `Bearer ${process.env.AI_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ model: process.env.AI_MODEL, messages: [{ role: "user", content: prompt }], temperature: 0.2, response_format: { type: "json_object" } }),
  });
  if (!response.ok) throw httpError(502, `在线模型请求失败（HTTP ${response.status}）`);
  const content = (await response.json())?.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw httpError(502, "在线模型没有返回可用内容");
  return content;
}

async function sendAnthropicRequest(baseUrl, prompt) {
  const response = await fetch(anthropicMessagesUrl(baseUrl), {
    method: "POST",
    signal: AbortSignal.timeout(40_000),
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.AI_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.AI_MODEL,
      max_tokens: 700,
      temperature: 0.2,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!response.ok) {
    const detail = await readProviderError(response);
    const hint = response.status === 404
      ? "请确认 AI_BASE_URL 为 https://api.anthropic.com，且 AI_MODEL 是可用的 Claude 模型。"
      : "请检查 Netlify 中的 Anthropic 配置。";
    throw httpError(502, `Claude 请求失败（HTTP ${response.status}）。${detail ? `Anthropic：${detail}。` : ""}${hint}`);
  }
  const content = (await response.json())?.content?.filter((block) => block.type === "text").map((block) => block.text).join("\n");
  if (!content) throw httpError(502, "Claude 没有返回可用文本");
  return content;
}

function anthropicMessagesUrl(baseUrl) {
  // Accept the Anthropic API root, /v1, or an already-complete Messages URL.
  // This prevents a duplicated /v1/messages path when configuring Netlify.
  const root = baseUrl.replace(/\/+$/, "").replace(/\/v1(?:\/messages)?$/, "");
  return `${root}/v1/messages`;
}

async function readProviderError(response) {
  try {
    const payload = await response.json();
    return cleanText(payload?.error?.message, 220);
  } catch {
    return "";
  }
}

function extractJsonObject(content) { return content.match(/\{[\s\S]*\}/)?.[0] || ""; }
function normalizeModelResult(result, material) {
  const topicId = TOPIC_IDS.has(result?.topicId) ? result.topicId : "works";
  const contentType = TYPE_IDS.has(result?.contentType) ? result.contentType : material.contentType;
  const title = cleanText(result?.title, 60) || material.sourceTitle || "未命名资料";
  const summary = cleanText(result?.summary, 280) || "AI 未能生成摘要，请手动补充。";
  const reason = cleanText(result?.reason, 180) || "根据资料主题拟定，建议人工复核。";
  return { title, summary, topicId, contentType, confidence: Math.max(0, Math.min(1, Number(result?.confidence) || 0.5)), reason, sourceUrl: material.sourceUrl, originalText: material.originalText };
}

function cleanText(value, max) { return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : ""; }
function demoSummarize(material) {
  const text = `${material.sourceTitle} ${material.originalText}`.toLowerCase();
  const choices = [["treasury", /预算|财务|金融|股票|投资|商业|支付|价格|economy|finance|market/], ["justice", /法律|合规|监管|审计|隐私|风险|条例|law|policy|security/], ["rites", /教育|文化|设计规范|标准|课程|活动|阅读|culture|education/], ["military", /战略|安全|竞争|芯片|军事|攻防|strategy|defense/], ["officials", /团队|组织|人才|职业|招聘|人物|公司治理|people|team|career/]];
  const topicId = choices.find(([, pattern]) => pattern.test(text))?.[0] || "works";
  const sentences = material.originalText.split(/(?<=[。！？.!?])\s*/).filter(Boolean);
  return { title: material.sourceTitle === "手动收录的文字" ? truncate(sentences[0] || "未命名文字", 30) : truncate(material.sourceTitle, 30), summary: truncate(sentences.slice(0, 2).join(" ") || material.originalText, 110), topicId, contentType: material.contentType, confidence: 0.56, reason: "当前未配置在线模型，已按关键词生成演示性分类；请人工确认。", sourceUrl: material.sourceUrl, originalText: material.originalText };
}

function truncate(value, max) { return value.length > max ? `${value.slice(0, max - 1)}…` : value; }
function httpError(statusCode, message) { const error = new Error(message); error.statusCode = statusCode; return error; }
function json(statusCode, payload) { return { statusCode, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, body: JSON.stringify(payload) }; }

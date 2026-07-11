const TOPICS = [
  { id: "officials", label: "吏 · 名籍", short: "吏" },
  { id: "treasury", label: "户 · 府库", short: "户" },
  { id: "rites", label: "礼 · 典章", short: "礼" },
  { id: "military", label: "兵 · 行令", short: "兵" },
  { id: "justice", label: "刑 · 稽核", short: "刑" },
  { id: "works", label: "工 · 营造", short: "工" },
];

const TYPES = [
  { id: "WEB_ARTICLE", label: "网页文章" },
  { id: "NOTE", label: "笔记文字" },
  { id: "DOCUMENT", label: "文档资料" },
];

const STORE_KEY = "archive-assistant-alpha-v2";
const LEGACY_STORE_KEY = "archive-assistant-poc-items-v1";
const EXPORT_VERSION = 1;
const VIEW_HASHES = { inbox: "#inbox", library: "#library", settings: "#settings", detail: "#detail", review: "#review" };
const state = {
  view: "inbox",
  sourceType: "url",
  pending: null,
  activeTopic: "all",
  selectedId: null,
  search: "",
  sort: "updated",
  ai: { configured: false, provider: null },
  installPrompt: null,
};
const $ = (selector) => document.querySelector(selector);

function now() { return new Date().toISOString(); }

function normalizeItem(item) {
  if (!item || typeof item !== "object") return null;
  const title = cleanText(item.title, 120);
  if (!title) return null;
  const createdAt = validDate(item.createdAt) ? item.createdAt : now();
  return {
    id: typeof item.id === "string" && item.id ? item.id : crypto.randomUUID(),
    title,
    summary: cleanText(item.summary, 1_000) || "尚未填写摘要。",
    topicId: TOPICS.some((topic) => topic.id === item.topicId) ? item.topicId : "works",
    contentType: TYPES.some((type) => type.id === item.contentType) ? item.contentType : "NOTE",
    sourceUrl: safeHttpUrl(item.sourceUrl) || "",
    originalText: cleanText(item.originalText, 30_000),
    createdAt,
    updatedAt: validDate(item.updatedAt) ? item.updatedAt : createdAt,
  };
}

function validDate(value) { return typeof value === "string" && !Number.isNaN(Date.parse(value)); }
function cleanText(value, maxLength) { return typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, maxLength) : ""; }
function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url.toString() : "";
  } catch { return ""; }
}

function getItems() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.map(normalizeItem).filter(Boolean) : [];
  } catch { return []; }
}

function saveItems(items) {
  localStorage.setItem(STORE_KEY, JSON.stringify(items.map(normalizeItem).filter(Boolean)));
  renderOverview();
}

function migrateLegacyItems() {
  if (localStorage.getItem(STORE_KEY) || !localStorage.getItem(LEGACY_STORE_KEY)) return;
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORE_KEY));
    if (Array.isArray(legacy)) saveItems(legacy);
  } catch { /* Leave unreadable legacy data untouched. */ }
}

function topicLabel(id) { return TOPICS.find((topic) => topic.id === id)?.label || "未分类"; }
function typeLabel(id) { return TYPES.find((type) => type.id === id)?.label || "资料"; }
function dateLabel(value) { return new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" }).format(new Date(value)); }
function relativeDate(value) {
  const delta = Date.now() - new Date(value).getTime();
  const hours = Math.floor(delta / 3_600_000);
  if (hours < 1) return "刚刚";
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days} 天前` : dateLabel(value);
}
function escapeHtml(value) { return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;"); }

function setView(name, { history = true } = {}) {
  if (!VIEW_HASHES[name]) name = "inbox";
  state.view = name;
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === `${name}-view`));
  document.querySelectorAll("[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === name));
  if (window.history && typeof window.history.pushState === "function" && location.hash !== VIEW_HASHES[name]) {
    window.history.pushState({}, "", VIEW_HASHES[name]);
  }
  if (name === "inbox") renderInbox();
  if (name === "library") renderLibrary();
  if (name === "detail") renderDetail();
  if (name === "settings") renderSettings();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function restoreViewFromHash() {
  const name = Object.entries(VIEW_HASHES).find(([, hash]) => hash === location.hash)?.[0] || "inbox";
  if (name === "detail" || name === "review") return setView("inbox", { history: false });
  setView(name, { history: false });
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 3000);
}

function sortedItems(items, sort = state.sort) {
  return [...items].sort((a, b) => {
    if (sort === "title") return a.title.localeCompare(b.title, "zh-CN");
    if (sort === "created") return b.createdAt.localeCompare(a.createdAt);
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function renderOverview() {
  const items = getItems();
  const weekAgo = Date.now() - 7 * 24 * 3_600_000;
  const counts = new Map(TOPICS.map((topic) => [topic.id, 0]));
  items.forEach((item) => counts.set(item.topicId, (counts.get(item.topicId) || 0) + 1));
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  $("#stat-total").textContent = String(items.length);
  $("#stat-week").textContent = String(items.filter((item) => new Date(item.createdAt).getTime() >= weekAgo).length);
  $("#stat-topic").textContent = top?.[1] ? TOPICS.find((topic) => topic.id === top[0])?.short || "—" : "—";
}

function itemMarkup(item, index, { detailed = false } = {}) {
  const source = item.sourceUrl ? `<a class="item-source" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noreferrer" onclick="event.stopPropagation()">来源 ↗</a>` : "";
  return `<button class="archive-item ${detailed ? "detailed" : ""}" type="button" data-item-id="${item.id}">
    <span class="item-index">${String(index + 1).padStart(2, "0")}</span>
    <span class="item-body"><span class="item-kicker">${escapeHtml(topicLabel(item.topicId))} · ${escapeHtml(typeLabel(item.contentType))}</span><strong>${escapeHtml(item.title)}</strong><span class="item-summary">${escapeHtml(item.summary)}</span></span>
    <span class="item-tail"><time datetime="${item.updatedAt}">${relativeDate(item.updatedAt)}</time>${source}</span>
  </button>`;
}

function bindItemOpens(root) {
  root.querySelectorAll("[data-item-id]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedId = button.dataset.itemId;
      setView("detail");
    });
  });
}

function renderInbox() {
  renderOverview();
  const root = $("#recent-list");
  const items = sortedItems(getItems()).slice(0, 4);
  root.innerHTML = items.length
    ? items.map((item, index) => itemMarkup(item, index)).join("")
    : '<div class="empty-state"><strong>第一卷还未入库。</strong><p>从网页链接或一段文字开始，先让 AI 生成一份可复核的草稿。</p></div>';
  bindItemOpens(root);
}

function renderLibrary() {
  const allItems = getItems();
  const query = state.search.trim().toLocaleLowerCase();
  const items = sortedItems(allItems.filter((item) => {
    const inTopic = state.activeTopic === "all" || item.topicId === state.activeTopic;
    const haystack = `${item.title}\n${item.summary}\n${item.originalText}`.toLocaleLowerCase();
    return inTopic && (!query || haystack.includes(query));
  }));
  $("#library-count").textContent = query || state.activeTopic !== "all" ? `显示 ${items.length} / ${allItems.length} 卷` : `共 ${allItems.length} 卷资料`;
  const rail = $("#topic-rail");
  rail.innerHTML = [{ id: "all", label: "全部" }, ...TOPICS].map((topic) => `<button class="topic-filter ${state.activeTopic === topic.id ? "active" : ""}" type="button" data-topic="${topic.id}">${topic.label}</button>`).join("");
  rail.querySelectorAll("[data-topic]").forEach((button) => button.addEventListener("click", () => { state.activeTopic = button.dataset.topic; renderLibrary(); }));
  const root = $("#archive-list");
  root.innerHTML = items.length
    ? items.map((item, index) => itemMarkup(item, index, { detailed: true })).join("")
    : '<div class="empty-state"><strong>没有找到对应资料。</strong><p>调整关键词或六部筛选，也可以回到收录台新增一卷。</p></div>';
  bindItemOpens(root);
}

function renderDetail() {
  const item = getItems().find((entry) => entry.id === state.selectedId);
  if (!item) return setView("library");
  $("#detail-topic").textContent = topicLabel(item.topicId);
  $("#detail-title").textContent = item.title;
  const source = item.sourceUrl ? `<a class="source-link" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noreferrer">打开原始来源 ↗</a>` : "";
  $("#detail-content").innerHTML = `<article class="document-sheet">
    <div class="document-actions"><span>更新于 ${relativeDate(item.updatedAt)}</span><button class="text-button" type="button" id="edit-item-button">编辑资料</button></div>
    <div id="detail-read">
      <p class="detail-summary">${escapeHtml(item.summary)}</p>
      <dl class="document-meta"><div><dt>收录时间</dt><dd>${dateLabel(item.createdAt)}</dd></div><div><dt>资料类型</dt><dd>${escapeHtml(typeLabel(item.contentType))}</dd></div></dl>
      ${source}
      <section class="original-content"><span class="field-label">原文节选</span><p>${escapeHtml(item.originalText || "未保存原文。")}</p></section>
    </div>
    <form id="detail-edit" hidden>
      <div class="form-grid"><label class="span-2"><span class="field-label">卷名</span><input name="title" maxlength="120" value="${escapeHtml(item.title)}" required /></label><label class="span-2"><span class="field-label">摘要</span><textarea name="summary" maxlength="1000" required>${escapeHtml(item.summary)}</textarea></label><label><span class="field-label">归属</span><select name="topicId">${TOPICS.map((topic) => `<option value="${topic.id}" ${topic.id === item.topicId ? "selected" : ""}>${topic.label}</option>`).join("")}</select></label><label><span class="field-label">资料类型</span><select name="contentType">${TYPES.map((type) => `<option value="${type.id}" ${type.id === item.contentType ? "selected" : ""}>${type.label}</option>`).join("")}</select></label></div><div class="form-actions"><button class="primary-action" type="submit"><span>保存修改</span><b>↗</b></button><button class="secondary-action" type="button" id="cancel-edit-button">取消</button></div>
    </form>
    <button class="danger-action" type="button" id="delete-button">删除此卷</button>
  </article>`;
  $("#edit-item-button").addEventListener("click", () => toggleEdit(true));
  $("#cancel-edit-button").addEventListener("click", () => toggleEdit(false));
  $("#detail-edit").addEventListener("submit", saveDetailEdit);
  $("#delete-button").addEventListener("click", deleteSelected);
}

function toggleEdit(editing) {
  $("#detail-read").hidden = editing;
  $("#detail-edit").hidden = !editing;
  $("#edit-item-button").hidden = editing;
  if (editing) $("#detail-edit input[name='title']").focus();
}

function saveDetailEdit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const items = getItems().map((item) => item.id === state.selectedId ? {
    ...item,
    title: cleanText(form.get("title"), 120),
    summary: cleanText(form.get("summary"), 1_000),
    topicId: form.get("topicId"),
    contentType: form.get("contentType"),
    updatedAt: now(),
  } : item);
  saveItems(items);
  showToast("修改已保存到此浏览器");
  renderDetail();
}

function deleteSelected() {
  const item = getItems().find((entry) => entry.id === state.selectedId);
  if (!item || !window.confirm(`删除「${item.title}」？此操作仅影响当前浏览器。`)) return;
  saveItems(getItems().filter((entry) => entry.id !== item.id));
  showToast("此卷已删除");
  setView("library");
}

function setupReviewOptions() {
  $("#review-topic-input").innerHTML = TOPICS.map((topic) => `<option value="${topic.id}">${topic.label}</option>`).join("");
  $("#review-type-input").innerHTML = TYPES.map((type) => `<option value="${type.id}">${type.label}</option>`).join("");
}

function openReview(result) {
  state.pending = result;
  $("#review-title-input").value = result.title;
  $("#review-summary-input").value = result.summary;
  $("#review-topic-input").value = TOPICS.some((topic) => topic.id === result.topicId) ? result.topicId : "works";
  $("#review-type-input").value = TYPES.some((type) => type.id === result.contentType) ? result.contentType : "NOTE";
  $("#review-reason").textContent = result.reason;
  const confidence = Math.round(Number(result.confidence || 0.5) * 100);
  $("#confidence-copy").textContent = result.isDemo ? "演示归纳 · 请人工核对" : `${state.ai.provider === "anthropic" ? "Claude" : "在线模型"} 归档置信度`;
  $("#confidence-value").textContent = `${confidence}%`;
  const context = $("#review-source-context");
  if (result.sourceUrl) { context.innerHTML = `来源：<a href="${escapeHtml(result.sourceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(result.sourceUrl)}</a>`; context.hidden = false; } else { context.hidden = true; }
  setView("review");
}

function setSourceType(type) {
  state.sourceType = type;
  document.querySelectorAll(".source-tab").forEach((button) => {
    const active = button.dataset.source === type;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  const urlMode = type === "url";
  $("#source-label").textContent = urlMode ? "网页链接" : "待归档文字";
  $("#source-hint").textContent = urlMode ? "系统会提取公开网页正文，再生成摘要与六部建议。" : "可贴入会议笔记、灵感片段或任何想留存的文字。";
  $("#source-input").placeholder = urlMode ? "粘贴一篇值得留存的网页链接…" : "粘贴想整理的文字…";
}

async function submitIntake(event) {
  event.preventDefault();
  const source = $("#source-input").value.trim();
  if (!source) return;
  const button = $("#analyze-button");
  button.disabled = true;
  button.querySelector("span").textContent = "正在拟卷…";
  try {
    const response = await fetch("/api/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sourceType: state.sourceType, source }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "归纳未完成，请稍后重试。" );
    openReview(data);
  } catch (error) {
    showToast(error.message || "网络出现问题，请稍后重试。");
  } finally {
    button.disabled = false;
    button.querySelector("span").textContent = "请 AI 拟卷";
  }
}

function confirmReview(event) {
  event.preventDefault();
  if (!state.pending) return;
  const stamp = now();
  const item = normalizeItem({
    id: crypto.randomUUID(),
    title: $("#review-title-input").value,
    summary: $("#review-summary-input").value,
    topicId: $("#review-topic-input").value,
    contentType: $("#review-type-input").value,
    sourceUrl: state.pending.sourceUrl,
    originalText: state.pending.originalText,
    createdAt: stamp,
    updatedAt: stamp,
  });
  saveItems([item, ...getItems()]);
  state.pending = null;
  $("#source-input").value = "";
  showToast("已收入资料库");
  setView("library");
}

function renderSettings() {
  const configured = state.ai.configured;
  const provider = state.ai.provider === "anthropic" ? "Claude / Anthropic" : "兼容在线模型";
  $("#settings-ai-status").innerHTML = configured
    ? `<span class="status-dot"></span><strong>已连接 ${provider}</strong><span>密钥仅存在 Netlify 环境变量</span>`
    : `<span class="status-dot muted"></span><strong>演示归纳模式</strong><span>尚未读取到在线模型配置</span>`;
  $("#sidebar-status").textContent = configured ? provider : "演示归纳模式";
  $("#sidebar-status-dot").classList.toggle("muted", !configured);
  $("#model-status").textContent = configured ? (state.ai.provider === "anthropic" ? "Claude 已连接" : "AI 已连接") : "演示归纳";
  $("#intake-provider-label").textContent = configured ? `${state.ai.provider === "anthropic" ? "CLAUDE" : "AI"} 归纳` : "演示归纳";
}

function exportItems() {
  const payload = { format: "archive-assistant", version: EXPORT_VERSION, exportedAt: now(), items: getItems() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `juhe-shiyi-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("资料库备份已导出");
}

function importItems(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      const incoming = Array.isArray(parsed) ? parsed : parsed.items;
      if (!Array.isArray(incoming)) throw new Error("备份文件不包含资料列表");
      const existing = new Map(getItems().map((item) => [item.id, item]));
      const valid = incoming.map(normalizeItem).filter(Boolean);
      valid.forEach((item) => {
        const current = existing.get(item.id);
        if (!current || item.updatedAt > current.updatedAt) existing.set(item.id, item);
      });
      saveItems([...existing.values()]);
      showToast(`已导入 ${valid.length} 卷资料`);
      renderSettings();
    } catch (error) { showToast(error.message || "无法读取该备份文件"); }
    event.target.value = "";
  };
  reader.readAsText(file);
}

function clearItems() {
  if (!getItems().length) return showToast("资料库已经是空的");
  if (!window.confirm("清空当前浏览器中的全部资料？建议先导出备份。")) return;
  localStorage.removeItem(STORE_KEY);
  state.selectedId = null;
  renderOverview();
  showToast("已清空当前浏览器资料");
  renderSettings();
}

async function loadHealth() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    state.ai = { configured: Boolean(data.configured), provider: data.provider || null };
  } catch { state.ai = { configured: false, provider: null }; }
  renderSettings();
}

function setupInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.installPrompt = event;
    $("#install-button").disabled = false;
    $("#install-copy").textContent = "此浏览器支持安装。将它加入主屏幕后可像独立应用一样使用。";
  });
  window.addEventListener("appinstalled", () => {
    state.installPrompt = null;
    $("#install-button").disabled = true;
    $("#install-copy").textContent = "已安装到此设备。";
  });
  $("#install-button").addEventListener("click", async () => {
    if (!state.installPrompt) return;
    await state.installPrompt.prompt();
    await state.installPrompt.userChoice;
    state.installPrompt = null;
    $("#install-button").disabled = true;
  });
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/service-worker.js").catch(() => {});
}

document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
document.querySelectorAll(".source-tab").forEach((button) => button.addEventListener("click", () => setSourceType(button.dataset.source)));
$("#intake-form").addEventListener("submit", submitIntake);
$("#review-form").addEventListener("submit", confirmReview);
$("#discard-button").addEventListener("click", () => { state.pending = null; setView("inbox"); });
$("#library-search").addEventListener("input", (event) => { state.search = event.target.value; renderLibrary(); });
$("#library-sort").addEventListener("change", (event) => { state.sort = event.target.value; renderLibrary(); });
$("#export-button").addEventListener("click", exportItems);
$("#import-input").addEventListener("change", importItems);
$("#clear-button").addEventListener("click", clearItems);
window.addEventListener("popstate", restoreViewFromHash);

migrateLegacyItems();
setupReviewOptions();
setSourceType("url");
setupInstallPrompt();
registerServiceWorker();
restoreViewFromHash();
renderOverview();
loadHealth();

const TOPICS = [
  { id: "officials", label: "吏 · 名籍" },
  { id: "treasury", label: "户 · 府库" },
  { id: "rites", label: "礼 · 典章" },
  { id: "military", label: "兵 · 行令" },
  { id: "justice", label: "刑 · 稽核" },
  { id: "works", label: "工 · 营造" },
];

const TYPES = [
  { id: "WEB_ARTICLE", label: "网页文章" },
  { id: "NOTE", label: "笔记文字" },
  { id: "DOCUMENT", label: "文档资料" },
];

const STORE_KEY = "archive-assistant-poc-items-v1";
const state = { sourceType: "url", pending: null, activeTopic: "all", selectedId: null };
const $ = (selector) => document.querySelector(selector);

function getItems() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveItems(items) {
  localStorage.setItem(STORE_KEY, JSON.stringify(items));
}

function topicLabel(id) {
  return TOPICS.find((topic) => topic.id === id)?.label || "未分类";
}

function typeLabel(id) {
  return TYPES.find((type) => type.id === id)?.label || "资料";
}

function dateLabel(value) {
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" }).format(new Date(value));
}

function truncate(value, limit = 64) {
  return value.length > limit ? `${value.slice(0, limit)}…` : value;
}

function setView(name) {
  document.querySelectorAll(".view").forEach((view) => view.classList.remove("active"));
  $(`#${name}-view`).classList.add("active");
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (name === "collect") renderRecent();
  if (name === "library") renderLibrary();
  if (name === "detail") renderDetail();
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2600);
}

function makeItemMarkup(item, index, className) {
  return `
    <button class="${className}" type="button" data-item-id="${item.id}">
      <span class="item-no">${String(index + 1).padStart(2, "0")}</span>
      <span>
        <span class="item-title">${escapeHtml(item.title)}</span>
        <span class="item-summary">${escapeHtml(item.summary)}</span>
      </span>
      <span class="item-topic">${topicLabel(item.topicId)}</span>
    </button>`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function bindItemOpens(root) {
  root.querySelectorAll("[data-item-id]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedId = button.dataset.itemId;
      setView("detail");
    });
  });
}

function renderRecent() {
  const root = $("#recent-list");
  const items = getItems().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);
  root.innerHTML = items.length
    ? items.map((item, index) => makeItemMarkup(item, index, "recent-item")).join("")
    : '<p class="empty-state">尚无归档。先收录一篇你想留住的资料。</p>';
  bindItemOpens(root);
}

function renderLibrary() {
  const items = getItems().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const visibleItems = state.activeTopic === "all" ? items : items.filter((item) => item.topicId === state.activeTopic);
  $("#library-count").textContent = `共 ${items.length} 卷 · 当前显示 ${visibleItems.length} 卷`;
  const rail = $("#topic-rail");
  rail.innerHTML = [{ id: "all", label: "全部" }, ...TOPICS]
    .map((topic) => `<button class="topic-filter ${state.activeTopic === topic.id ? "active" : ""}" type="button" data-topic="${topic.id}">${topic.label}</button>`)
    .join("");
  rail.querySelectorAll("[data-topic]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeTopic = button.dataset.topic;
      renderLibrary();
    });
  });
  const root = $("#archive-list");
  root.innerHTML = visibleItems.length
    ? visibleItems.map((item, index) => makeItemMarkup(item, index, "archive-item")).join("")
    : '<p class="empty-state">这一部暂时没有卷宗。</p>';
  bindItemOpens(root);
}

function renderDetail() {
  const item = getItems().find((entry) => entry.id === state.selectedId);
  if (!item) return setView("library");
  $("#detail-topic").textContent = topicLabel(item.topicId);
  $("#detail-title").textContent = item.title;
  $("#detail-summary").textContent = item.summary;
  $("#detail-date").textContent = dateLabel(item.createdAt);
  $("#detail-type").textContent = typeLabel(item.contentType);
  $("#detail-original").textContent = item.originalText || "未保存原文。";
  const source = $("#detail-source");
  if (item.sourceUrl) {
    source.href = item.sourceUrl;
    source.hidden = false;
  } else {
    source.hidden = true;
  }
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
  $("#confidence-copy").textContent = result.isDemo ? "演示归纳 · 请人工核对" : "在线模型归档置信度";
  $("#confidence-value").textContent = `${confidence}%`;
  setView("review");
}

function setSourceType(type) {
  state.sourceType = type;
  document.querySelectorAll(".source-tab").forEach((button) => {
    const active = button.dataset.source === type;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  const input = $("#source-input");
  const urlMode = type === "url";
  $("#source-label").textContent = urlMode ? "网页链接" : "待归档文字";
  $("#source-hint").textContent = urlMode
    ? "系统会提取正文，再交给 AI 生成摘要和建议分类。"
    : "可贴入会议笔记、灵感片段或任何想留存的文字。";
  input.placeholder = urlMode ? "粘贴一篇值得留存的网页链接…" : "粘贴想整理的文字…";
}

async function submitIntake(event) {
  event.preventDefault();
  const source = $("#source-input").value.trim();
  if (!source) return;
  const button = $("#analyze-button");
  button.disabled = true;
  button.querySelector("span").textContent = "正在拟卷…";
  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceType: state.sourceType, source }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "归纳未完成，请稍后重试。");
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
  const item = {
    id: crypto.randomUUID(),
    title: $("#review-title-input").value.trim(),
    summary: $("#review-summary-input").value.trim(),
    topicId: $("#review-topic-input").value,
    contentType: $("#review-type-input").value,
    sourceUrl: state.pending.sourceUrl || "",
    originalText: state.pending.originalText || "",
    createdAt: new Date().toISOString(),
  };
  saveItems([item, ...getItems()]);
  state.pending = null;
  $("#source-input").value = "";
  showToast("已收入资料库");
  setView("library");
}

function deleteSelected() {
  const item = getItems().find((entry) => entry.id === state.selectedId);
  if (!item || !window.confirm(`删除「${item.title}」？`)) return;
  saveItems(getItems().filter((entry) => entry.id !== item.id));
  showToast("此卷已删除");
  setView("library");
}

async function loadHealth() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    $("#model-mode").textContent = data.configured ? (data.provider === "anthropic" ? "Claude 已连接" : "在线模型已连接") : "演示归纳";
  } catch {
    $("#model-mode").textContent = "离线预览";
  }
}

document.querySelectorAll("[data-nav]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.nav)));
document.querySelectorAll(".source-tab").forEach((button) => button.addEventListener("click", () => setSourceType(button.dataset.source)));
$("#intake-form").addEventListener("submit", submitIntake);
$("#review-form").addEventListener("submit", confirmReview);
$("#discard-button").addEventListener("click", () => { state.pending = null; setView("collect"); });
$("#delete-button").addEventListener("click", deleteSelected);

setupReviewOptions();
setSourceType("url");
renderRecent();
loadHealth();

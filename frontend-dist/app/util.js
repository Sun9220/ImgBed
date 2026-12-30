// 公共小工具：安全模板、接口请求、弹窗、格式化、链接
const Q = window.Quiet;
export const { toast, confirm, icon, esc } = Q;

/* ---------- 模板：插值默认转义，只有 raw() 和嵌套的 html`` 原样输出 ---------- */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(String(s));
const val = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join("") : v == null || v === false ? "" : esc(v);
export const html = (t, ...v) => new Raw(t.reduce((a, s, i) => a + s + (i < v.length ? val(v[i]) : ""), ""));
export const ic = k => raw(icon(k));
export const emptyState = (k, text) => raw(Q.empty(k, text));
export function el(tpl) { const t = document.createElement("template"); t.innerHTML = String(tpl).trim(); return document.importNode(t.content, true).firstElementChild; }
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- 本机存储 ---------- */
export const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 存储满了或被禁用，不影响使用 */ } },
};

/* ---------- 接口 ---------- */
export class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
export const hooks = { unauthorized() {} };
export function explain(status, text) {
  let m = text || "";
  try { const j = JSON.parse(text); m = j.error || j.message || ""; } catch { /* 纯文本 */ }
  m = String(m).replace(/^Error:\s*/, "").split("\n")[0].slice(0, 160);
  if (/^\s*</.test(m)) m = "";
  const known = { 401: "登录已过期，请重新登录", 403: "没有权限", 404: "没有找到", 409: "同名文件已存在", 413: "文件超过了单次请求的大小上限" }[status];
  return known && status !== 403 ? known : m || known || `服务器返回错误 ${status}`;
}
export async function api(path, { method, json, body, text } = {}) {
  let r;
  try {
    r = await fetch(path, {
      method: method || (json !== undefined || body !== undefined ? "POST" : "GET"),
      headers: json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: json !== undefined ? JSON.stringify(json) : body,
      credentials: "same-origin",
    });
  } catch { throw new ApiError("网络连不上，请检查后重试", 0); }
  const t = await r.text();
  if (r.status === 401) hooks.unauthorized();
  if (!r.ok) throw new ApiError(explain(r.status, t), r.status);
  if (text) return t;
  try { return JSON.parse(t); } catch { return t; }
}
/** 文件 ID 放进路径：逐段编码，保留斜杠 */
export const encPath = id => String(id).split("/").map(encodeURIComponent).join("/");

/** 限制并发地跑一批任务；返回 {ok:[…], bad:[{item,error}]} */
export async function pool(items, size, fn, onStep) {
  const ok = [], bad = []; let i = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const it = items[i++];
      try { ok.push(await fn(it) ?? it); } catch (e) { bad.push({ item: it, error: e.message }); }
      onStep && onStep(++done, items.length);
    }
  }));
  return { ok, bad };
}
export const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/* ---------- 格式化 ---------- */
export function size(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return bytes + " B";
  const u = ["KB", "MB", "GB", "TB"]; let i = -1;
  do { bytes /= 1024; i++; } while (bytes >= 1024 && i < 3);
  return (bytes >= 100 ? Math.round(bytes) : bytes.toFixed(1)) + " " + u[i];
}
export const metaSize = m => size(Number(m?.FileSizeBytes) || Number(m?.FileSize) * 1048576);
export function when(ts) {
  const d = new Date(Number(ts)); if (isNaN(d)) return "—";
  const p = n => String(n).padStart(2, "0"), n = new Date(), hm = p(d.getHours()) + ":" + p(d.getMinutes());
  if (d.toDateString() === n.toDateString()) return "今天 " + hm;
  return (d.getFullYear() === n.getFullYear() ? "" : d.getFullYear() + "-") + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + hm;
}
export const num = n => Number(n || 0).toLocaleString("zh-CN");
const EXT = {
  image: /^(jpe?g|png|gif|webp|bmp|svg|avif|ico|jfif|apng)$/, video: /^(mp4|webm|mov|m4v|mkv|avi|3gp|mpe?g|flv|wmv|ts|rmvb)$/,
  audio: /^(mp3|wav|ogg|flac|aac|m4a|wma|ape|opus)$/,
};
export function kind(name, mime = "") {
  const m = /^(image|video|audio)\//.exec(mime); if (m) return m[1];
  const x = (String(name).split(".").pop() || "").toLowerCase();
  return Object.keys(EXT).find(k => EXT[k].test(x)) || "file";
}
export const baseName = id => String(id).split("/").pop();

/* ---------- 链接 ---------- */
export const FORMATS = [["url", "链接"], ["md", "Markdown"], ["html", "HTML"], ["bb", "BBCode"]];
export function linkOf(prefix, id) { return (prefix || location.origin + "/file/").replace(/\/*$/, "/") + id; }
export function format(url, name, f) {
  const img = kind(name) === "image", safe = url.replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
  if (f === "md") return `${img ? "!" : ""}[${name.replace(/[[\]]/g, "")}](${safe})`;
  if (f === "html") return img ? `<img src="${esc(url)}" alt="${esc(name)}">` : `<a href="${esc(url)}">${esc(name)}</a>`;
  if (f === "bb") return img ? `[img]${url}[/img]` : `[url=${url}]${name}[/url]`;
  return url;
}
export const fmt = { get: () => store.get("linkFormat", "url"), set: v => store.set("linkFormat", v) };
export const fmtSeg = () => html`<div class="q-seg sm" data-fmt role="group" aria-label="链接格式">${FORMATS.map(([k, t]) => html`<button type="button" data-f="${k}" aria-current="${String(fmt.get() === k)}">${t}</button>`)}</div>`;

export async function copy(text, msg = "已复制") {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = document.createElement("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0"; document.body.append(t); t.select();
    const ok = document.execCommand("copy"); t.remove();
    if (!ok) { toast("没有复制成功，请手动复制"); return false; }
  }
  if (msg) toast(msg);
  return true;
}

/* ---------- 目录 ---------- */
export function cleanDir(s) { return String(s || "").trim().replace(/^\/+|\/+$/g, ""); }
export function dirError(s) {
  s = cleanDir(s); if (!s) return "";
  if (s.includes("..") || /(^|\/)\.(\/|$)/.test(s)) return "目录里不能有 . 或 ..";
  if (s.includes("//")) return "目录里有连续的斜杠";
  if (/[\\:*?"'<>| ()[\]{}#%^`~;@&=+$,]/.test(s)) return "目录里不能有空格和 : * ? & # 这类符号";
  return "";
}
let treeCache;
export function dirs(fresh) {
  if (!treeCache || fresh) treeCache = api("/api/directoryTree?cacheTime=" + (fresh ? 0 : 60)).then(r => {
    const out = [], walk = n => (n.children || []).forEach(c => { out.push(cleanDir(c.path)); walk(c); });
    walk(r.tree || {}); return out;
  }).catch(() => { treeCache = null; return []; });
  return treeCache;
}

/* ---------- 弹窗 ---------- */
export function modal({ title, body, foot, wide, cls = "", onClose }) {
  const back = document.activeElement, ov = el(html`<div class="q-overlay show"><div class="q-modal ${wide ? "fixed" : ""} ${cls}" role="dialog" aria-modal="true" aria-label="${title}">
    <div class="m-head"><h3>${title}</h3><button type="button" class="icon-btn" data-x aria-label="关闭">${ic("err")}</button></div>
    ${body}${foot ? html`<div class="q-foot">${foot}</div>` : ""}</div></div>`);
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    document.removeEventListener("keydown", key); ov.remove();
    if (!$(".q-overlay")) document.body.classList.remove("locked");
    if (back?.isConnected) back.focus({ preventScroll: true });
    onClose && onClose();
  };
  const top = () => $$(".q-overlay").pop() === ov;
  const key = e => {
    if (!top()) return;
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") {
      const f = $$("button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],video[controls]", ov).filter(x => x.offsetParent);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey ? i <= 0 : i === f.length - 1 || i < 0) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    }
  };
  let downOn = null;
  ov.addEventListener("pointerdown", e => { downOn = e.target; });
  ov.addEventListener("click", e => { if ((e.target === ov && downOn === ov) || e.target.closest("[data-x]")) close(); });
  document.addEventListener("keydown", key);
  document.body.append(ov); document.body.classList.add("locked");
  (ov.querySelector("[autofocus]") || ov.querySelector("input,textarea,select") || ov.querySelector("[data-x]")).focus({ preventScroll: true });
  return { el: ov, close };
}
/** 按钮忙碌态：防重复点，结束恢复 */
export async function busy(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true; btn.classList.add("is-busy");
  try { return await fn(); } finally { btn.disabled = false; btn.classList.remove("is-busy"); }
}
export const sw = (name, on, label, off) => html`<input type="checkbox" class="sw" role="switch" name="${name}" aria-label="${label}" ${on ? "checked" : ""} ${off ? "disabled" : ""}>`;

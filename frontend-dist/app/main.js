// 路由、登录状态、顶栏
import { html, el, $, api, ic, store, hooks, toast, emptyState } from "./util.js";

export const app = { cfg: {}, session: {}, admin: false, user: false };
const ROUTES = [
  { re: /^\/$/, view: "upload", need: "user", tab: "upload" },
  { re: /^\/dashboard\/?$/, view: "files", need: "admin", tab: "files", title: "文件" },
  { re: /^\/customerConfig\/?$/i, view: "users", need: "admin", tab: "users", title: "上传者" },
  { re: /^\/systemConfig\/?$/i, view: "settings", need: "admin", tab: "settings", title: "设置" },
  { re: /^\/(login|adminLogin)\/?$/i, view: "login", bare: true, title: "登录" },
  { re: /^\/browse(\/.*)?$/, view: "browse", tab: "browse", title: "浏览" },
  { re: /^\/blockimg\/?$/i, msg: ["ban", "这个文件已被屏蔽"] },
  { re: /^\/whiteliston\/?$/i, msg: ["shield", "已开启白名单模式，这个文件还没有放行"] },
];
const TABS = [["upload", "/", "上传"], ["files", "/dashboard", "文件"], ["users", "/customerConfig", "上传者"], ["settings", "/systemConfig", "设置"]];

const top = $("#top"), root = $("#view");
let cur = null, seq = 0;

export async function refreshSession() {
  const s = app.session = await api("/api/auth/sessionCheck");
  app.admin = !s.adminRequired || (s.valid && s.authType === "admin");
  app.user = !s.userRequired || !!s.valid || app.admin;
}
export const go = (url, replace) => { history[replace ? "replaceState" : "pushState"](null, "", url); return render(); };

function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem("theme", t); } catch { /* 忽略 */ } drawThemeBtn(); }
function drawThemeBtn() {
  const b = $("[data-theme-btn]"); if (!b) return;
  const dark = document.documentElement.dataset.theme === "dark";
  b.innerHTML = String(ic(dark ? "sun" : "moon")); b.setAttribute("aria-label", b.title = dark ? "切换到浅色" : "切换到深色");
}
let topKey = "";
function drawTop(route) {
  top.hidden = !!route.bare; if (route.bare) return;

  const name = String(app.cfg.ownerName || app.cfg.siteTitle || "图床"), signed = app.session.valid;
  const shape = `${app.admin}|${signed}|${name}`;
  if (topKey !== shape) {
    topKey = shape;
    top.innerHTML = String(html`<div class="top-in">
      <a class="brand" href="/">${app.cfg.logoUrl ? html`<img src="${app.cfg.logoUrl}" alt="">` : ""}<span>${name}</span></a>
      ${app.admin ? html`<nav class="q-seg nav" aria-label="主导航">${TABS.map(([k, h, t]) => html`<a href="${h}" data-tab="${k}">${t}</a>`)}</nav>` : ""}
      <span class="top-act"><button type="button" class="icon-btn" data-theme-btn></button>
      ${app.admin ? "" : html`<a class="q-btn ghost sm" href="/adminLogin">管理</a>`}
      ${signed ? html`<button type="button" class="icon-btn" data-exit aria-label="退出登录" title="退出登录">${ic("exit")}</button>` : ""}</span></div>`);
    drawThemeBtn();
  }
  top.querySelectorAll("[data-tab]").forEach(a => { const v = String(a.dataset.tab === route.tab); if (a.getAttribute("aria-current") !== v) a.setAttribute("aria-current", v); });
}
top.addEventListener("click", async e => {
  if (e.target.closest("[data-theme-btn]")) setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  if (e.target.closest("[data-exit]")) {
    try { await api("/api/auth/logout", { json: {} }); await refreshSession(); toast("已退出登录"); go(app.user ? "/" : "/login"); }
    catch (err) { toast(err.message, { kind: "err" }); }
  }
});

async function render() {
  const my = ++seq, path = decodeURI(location.pathname), route = ROUTES.find(r => r.re.test(path)) || { msg: ["search", "没有这个页面"] };
  const next = encodeURIComponent(location.pathname + location.search);
  if (route.need === "admin" && !app.admin) return go("/adminLogin?next=" + next, true);
  if (route.need === "user" && !app.user) return go("/login", true);
  const site = String(app.cfg.siteTitle || app.cfg.ownerName || "图床");
  document.title = route.title ? `${route.title} · ${site}` : site;
  drawTop(route);
  if (cur && cur.view === route.view && cur.inst?.update) return cur.inst.update();
  cur?.inst?.destroy?.(); cur = null;
  if (route.msg) { root.innerHTML = String(html`<div class="page narrow">${emptyState(...route.msg)}<p class="center"><a class="q-btn ghost" href="/">回到首页</a></p></div>`); return; }
  let mod;
  try { mod = await import(`./${route.view}.js`); }
  catch { if (my === seq) root.innerHTML = String(html`<div class="page narrow">${emptyState("warn", "页面没有加载成功，请刷新重试")}</div>`); return; }
  if (my !== seq) return;
  root.innerHTML = ""; window.scrollTo(0, 0);
  const box = document.createElement("div"); box.className = "fade"; root.append(box);
  cur = { view: route.view, inst: mod.default(box, app) };
}
addEventListener("popstate", render);
document.addEventListener("click", e => {
  const a = e.target.closest("a[href]");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute("download")) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || /^\/(file|api|static)\//.test(u.pathname)) return;
  e.preventDefault(); go(u.pathname + u.search);
});
// 链接格式切换，全站共用
document.addEventListener("click", e => {
  const b = e.target.closest("[data-fmt] [data-f]"); if (!b) return;
  store.set("linkFormat", b.dataset.f); document.dispatchEvent(new Event("fmt"));
});
let leaving = false;
hooks.unauthorized = async () => {
  if (leaving || /login/i.test(location.pathname)) return;
  leaving = true;
  try { await refreshSession(); toast("登录已过期，请重新登录", { kind: "warn" }); await render(); } catch { /* 下次操作再试 */ } finally { leaving = false; }
};

(async () => {
  root.innerHTML = '<div class="page narrow loading" role="status" aria-label="加载中"></div>';
  try {
    const [cfg] = await Promise.all([api("/api/userConfig"), refreshSession()]);
    app.cfg = typeof cfg === "object" ? cfg : {};
    if (app.cfg.siteIcon) document.querySelectorAll("link[rel=icon],link[rel=apple-touch-icon]").forEach(l => { l.href = app.cfg.siteIcon; });
    await render();
  } catch (e) {
    root.innerHTML = String(html`<div class="page narrow">${emptyState("warn", "连不上服务器：" + e.message)}<p class="center"><button type="button" class="q-btn" onclick="location.reload()">重试</button></p></div>`);
  }
})();

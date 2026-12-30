import { html, $, busy } from "./util.js";
import { go, refreshSession, app } from "./main.js";

export default function (root) {
  const isAdmin = () => /adminLogin/i.test(location.pathname);
  function draw() {
    const admin = isAdmin();
    root.innerHTML = String(html`<form class="login q-card" autocomplete="on">
      <h1>${String(app.cfg.ownerName || app.cfg.siteTitle || "图床")}</h1>
      <div class="q-seg fill" role="group" aria-label="登录身份">
        <button type="button" data-to="/login" aria-current="${String(!admin)}">上传</button>
        <button type="button" data-to="/adminLogin" aria-current="${String(admin)}">管理员</button></div>
      <div class="login-fields">
        ${admin ? html`<label class="field"><span>用户名</span><input class="in" name="username" autocomplete="username" autocapitalize="none"></label>` : ""}
        <label class="field"><span>${admin ? "密码" : "访问密码"}</span><input class="in" type="password" name="password" autocomplete="current-password"></label>
        <p class="err" role="alert"></p></div>
      <button class="q-btn wide">登录</button></form>`);
    $("input", root).focus();
  }
  draw();
  root.addEventListener("click", e => {
    const b = e.target.closest("[data-to]"); if (!b) return;
    const next = new URLSearchParams(location.search).get("next");
    go(b.dataset.to + (next ? "?next=" + encodeURIComponent(next) : ""), true);
  });
  root.addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, admin = isAdmin(), err = $(".err", root); err.textContent = "";
    await busy($(".q-btn", f), async () => {
      const r = await fetch(admin ? "/api/auth/adminLogin" : "/api/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(admin ? { username: f.username.value, password: f.password.value } : { authCode: f.password.value }),
      }).catch(() => null);
      if (!r) return void (err.textContent = "网络连不上，请检查后重试");
      if (!r.ok) {
        err.textContent = r.status === 401 ? (admin ? "用户名或密码不对" : "访问密码不对") : "服务器暂时不可用，请稍后重试";
        f.password.select(); return;
      }
      await refreshSession();
      const next = new URLSearchParams(location.search).get("next") || "";
      go(/^\/(?![/\\])/.test(next) ? next : admin ? "/dashboard" : "/", true);
    });
  });
  return { update: draw };
}

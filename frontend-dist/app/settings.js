import { html, raw, el, $, $$, ic, api, toast, modal, busy, confirm, copy, size, num, when, sw, emptyState, chunk } from "./util.js";
import { CHANNELS } from "./uploader.js";
import { app, go, refreshSession } from "./main.js";

const SECTIONS = [["s-over", "概览"], ["s-ch", "存储渠道"], ["s-site", "网站"], ["s-up", "上传默认值"], ["s-login", "登录"], ["s-safe", "访问与安全"], ["s-token", "API 令牌"], ["s-open", "对外接口"], ["s-data", "数据"]];
const Q = { enabled: false, limitGB: 10, threshold: 95 };
/* 渠道表单：[字段, 名称, 类型, 选项]；free = 由环境变量配置的渠道也能改 */
const FORM = {
  telegram: [["botToken", "机器人 Token", "secret", { must: 1 }], ["chatId", "频道 ID", "text", { must: 1 }], ["proxyUrl", "代理域名", "text", { free: 1, hint: "可选，访问不了 Telegram 时用" }]],
  cfr2: [["publicUrl", "公开访问地址", "text", { free: 1, hint: "只用于图片审查" }]],
  s3: [["endpoint", "Endpoint", "text", { must: 1 }], ["bucketName", "存储桶", "text", { must: 1 }], ["region", "区域", "text", { must: 1, def: "auto" }], ["accessKeyId", "Access Key ID", "secret", { must: 1 }], ["secretAccessKey", "Secret Access Key", "secret", { must: 1 }], ["cdnDomain", "CDN 域名", "text", { free: 1 }], ["pathStyle", "路径风格访问", "bool"]],
  discord: [["botToken", "机器人 Token", "secret", { must: 1 }], ["channelId", "频道 ID", "text", { must: 1 }], ["proxyUrl", "代理域名", "text", { free: 1 }], ["isNitro", "Nitro 会员（单文件 25 MB）", "bool", { free: 1 }]],
  huggingface: [["repo", "仓库", "text", { must: 1, hint: "格式：用户名/仓库名" }], ["token", "访问令牌", "secret", { must: 1 }], ["isPrivate", "私有仓库", "bool", { free: 1 }]],
  webdav: [["baseUrl", "WebDAV 地址", "text", { must: 1 }], ["username", "用户名", "text"], ["password", "密码", "secret"], ["publicUrl", "公开访问地址", "text", { free: 1, hint: "可选，能直接访问文件的网址" }], ["headers", "附加请求头", "json", { free: 1, hint: '可选，JSON 格式，例如 {"X-Key":"abc"}' }], ["createDirectory", "自动创建目录", "bool", { free: 1, def: true }]],
};
const HAS_QUOTA = ["cfr2", "s3", "webdav"];

/* 一个设置项：左边名称和说明，右边控件 */
const row = (name, hint, ctl) => html`<div class="set"><div><b>${name}</b>${hint ? html`<small>${hint}</small>` : ""}</div><div class="ctl">${ctl}</div></div>`;
const inp = (k, v, ph = "", type = "text") => html`<input class="in" data-k="${k}" type="${type}" value="${v ?? ""}" placeholder="${ph}" autocomplete="off" spellcheck="false">`;
const pwd = (k, v) => html`<input class="in" data-k="${k}" type="password" value="${v ?? ""}" autocomplete="new-password">`;
const tog = (k, v, label) => html`<input type="checkbox" class="sw" role="switch" data-k="${k}" aria-label="${label}" ${v ? "checked" : ""}>`;
const sel = (k, v, opts) => html`<select class="in" data-k="${k}">${opts.map(([a, b]) => html`<option value="${a}" ${String(v ?? "") === String(a) ? "selected" : ""}>${b}</option>`)}</select>`;
const get = (o, p) => p.split(".").reduce((x, k) => x?.[k], o);
const put = (o, p, v) => { const ks = p.split("."), l = ks.pop(); ks.reduce((x, k) => x[k] ??= {}, o)[l] = v; };
const fail = e => toast(e.message, { kind: "err" });

export default function (root) {
  let alive = true, upload, quota = {}, page, sec, oth;
  root.innerHTML = String(html`<div class="page settings"><div class="q-toc-wrap"><nav class="q-toc" aria-label="设置目录">${SECTIONS.map(([id, t], i) => html`<button type="button" data-to="${id}" aria-current="${String(!i)}">${t}</button>`)}</nav>
    <div class="q-scroll" tabindex="-1">${SECTIONS.map(([id, t]) => html`<section id="${id}"><h2>${t}</h2><div class="s-body loading"></div></section>`)}</div></div></div>`);
  Quiet.toc($(".q-toc", root), $(".q-scroll", root));
  const body = id => $(`#${id} .s-body`, root);
  const fill = (id, tpl) => { const b = body(id); if (!b) return; b.className = "s-body"; b.innerHTML = String(tpl); };

  /* ---------- 改了就存：同一份配置排队提交，失败把控件改回去 ---------- */
  function saver(url, obj, onSaved) {
    let line = Promise.resolve();
    return () => { const p = line.then(() => api(url, { json: obj() })); line = p.catch(() => {}); return p.then(r => { onSaved && onSaved(r); return r; }); };
  }
  const savePage = saver("/api/manage/sysConfig/page", () => page);
  const saveUpload = saver("/api/manage/sysConfig/upload", () => upload);
  // 密码不在这里提交，后端会保留原来的
  const saveSec = saver("/api/manage/sysConfig/security", () => ({ upload: sec.upload, access: sec.access }));
  const saveOth = saver("/api/manage/sysConfig/others", () => oth, r => { if (r?.webDAV) { oth.webDAV.internalToken = r.webDAV.internalToken; oth.webDAV.internalTokenId = r.webDAV.internalTokenId; } });
  /** 监听一个板块里 data-k 控件；read/write 负责存取，check 返回错误文字就不存 */
  function bind(box, { read, write, save, check, after }) {
    box.addEventListener("change", async e => {
      const t = e.target, k = t.dataset.k; if (!k) return;
      const old = read(k), v = t.type === "checkbox" ? t.checked : t.type === "number" ? Number(t.value) : t.value.trim();
      const back = () => { if (t.type === "checkbox") t.checked = !!old; else t.value = old ?? ""; };
      const bad = check && check(k, v); if (bad) { back(); return toast(bad, { kind: "warn" }); }
      write(k, v);
      try { await save(k); toast("已保存"); after && after(k, v); } catch (x) { write(k, old); back(); fail(x); }
    });
  }
  const load = (ids, p, draw) => p.then(r => alive && draw(r)).catch(e => alive && ids.forEach(id => fill(id, emptyState("warn", "没有加载出来：" + e.message))));

  /* ---------- 概览 ---------- */
  load(["s-over"], Promise.all([api("/api/manage/quota"), api("/api/manage/batch/index/config").catch(() => ({}))]), ([q, c]) => {
    quota = q.quotaStats || {}; const names = Object.entries(quota).sort((a, b) => b[1].usedMB - a[1].usedMB), max = Math.max(1, ...names.map(n => n[1].usedMB));
    fill("s-over", html`<div class="nums"><div><b>${num(q.totalCount)}</b><span>个文件</span></div><div><b>${size(q.totalSizeMB * 1048576)}</b><span>占用空间</span></div><div><b>${(c.databaseType || "—").toUpperCase()}</b><span>数据库</span></div><div><b>${q.lastUpdated ? when(q.lastUpdated) : "—"}</b><span>索引更新</span></div></div>
      ${names.length ? html`<div class="usage">${names.map(([n, s]) => html`<div><span>${n}</span><i><u style="width:${(s.usedMB / max * 100).toFixed(1)}%"></u></i><span class="q-sub">${size(s.usedMB * 1048576)} · ${num(s.fileCount)} 个</span></div>`)}</div>` : ""}`);
    if (upload) drawChannels();
  });

  /* ---------- 渠道 ---------- */
  function drawChannels() {
    const all = Object.keys(CHANNELS).flatMap(t => (upload[t]?.channels || []).map((c, i) => ({ t, c, i })));
    const lb = Object.keys(CHANNELS).filter(t => t !== "cfr2" && (upload[t]?.channels || []).length > 1);
    fill("s-ch", html`${all.length ? all.map(({ t, c, i }) => {
      const u = quota[c.name], q = c.quota, pct = q?.enabled && u ? Math.min(100, u.usedMB / 1024 / q.limitGB * 100) : null;
      return html`<div class="ch ${c.enabled ? "" : "off"}" data-t="${t}" data-i="${i}">${sw("on", c.enabled, `启用 ${c.name}`)}<button type="button" class="ch-main" data-edit><b>${c.name}</b><span class="q-sub">${CHANNELS[t]}${c.fixed ? " · 由环境变量配置" : ""}${u ? ` · ${size(u.usedMB * 1048576)}` : ""}${pct != null ? ` / ${q.limitGB} GB` : ""}</span>${pct != null ? html`<i class="meter ${pct >= q.threshold ? "hot" : ""}"><u style="width:${pct}%"></u></i>` : ""}</button>
        <button type="button" class="icon-btn" data-edit aria-label="编辑 ${c.name}" title="编辑">${ic("edit")}</button>${c.fixed ? "" : html`<button type="button" class="icon-btn" data-rm aria-label="删除 ${c.name}" title="删除">${ic("trash")}</button>`}</div>`;
    }) : emptyState("box", "还没有存储渠道，先加一个才能上传")}
      <div class="s-act"><button type="button" class="q-btn ghost sm" data-add>${ic("plus")}添加渠道</button></div>
      ${lb.map(t => row(`${CHANNELS[t]} 负载均衡`, "上传时在多个渠道之间轮换", html`<input type="checkbox" class="sw" role="switch" data-lb="${t}" aria-label="${CHANNELS[t]} 负载均衡" ${upload[t].loadBalance?.enabled ? "checked" : ""}>`))}`);
  }
  async function commitUpload(change, msg) {   // 先改副本，存成功才换上去
    const old = upload; upload = structuredClone(upload); change(upload);
    try { await saveUpload(); toast(msg); drawChannels(); return true; } catch (e) { upload = old; drawChannels(); fail(e); return false; }
  }
  function channelDialog(t, i) {
    const old = t ? upload[t].channels[i] : null, types = Object.keys(CHANNELS).filter(k => k !== "cfr2");
    let type = t || "telegram";
    const fields = () => {
      const c = old || {}, q = { ...Q, ...c.quota };
      return html`${FORM[type].map(([k, n, ty, o = {}]) => {
        const lock = old?.fixed && !o.free, v = c[k] ?? o.def, dis = lock ? raw("disabled") : "";
        return ty === "bool" ? html`<div class="field"><span>${n}</span>${sw(k, v, n, lock)}</div>` : html`<label class="field"><span>${n}${o.must ? "" : html`<small>可选</small>`}</span><div>${ty === "json" ? html`<textarea class="in" name="${k}" rows="2" spellcheck="false" ${dis}>${v && Object.keys(v).length ? JSON.stringify(v, null, 2) : ""}</textarea>` : html`<input class="in" name="${k}" type="${ty === "secret" ? "password" : "text"}" value="${v ?? ""}" autocomplete="new-password" spellcheck="false" ${dis}>`}${o.hint ? html`<small class="q-sub">${o.hint}</small>` : ""}</div></label>`;
      })}${HAS_QUOTA.includes(type) ? html`<div class="field"><span>容量限制</span><div class="inline">${sw("quotaOn", q.enabled, "容量限制")}<input class="in num" name="limitGB" type="number" min="0.1" step="any" value="${q.limitGB}" aria-label="容量上限 GB"><span class="q-sub">GB，用到</span><input class="in num" name="threshold" type="number" min="50" max="100" value="${q.threshold}" aria-label="停用百分比"><span class="q-sub">% 就停止写入</span></div></div>` : ""}`;
    };
    const m = modal({ title: old ? `编辑 ${old.name}` : "添加渠道", cls: "form", body: html`<form>${old ? "" : html`<label class="field"><span>类型</span><select class="in" name="_type">${types.map(k => html`<option value="${k}">${CHANNELS[k]}</option>`)}</select></label><label class="field"><span>名称</span><div><input class="in" name="_name" autocomplete="off"><small class="q-sub">之后不能改。只能用文字、数字、- 和 _</small></div></label>`}<div data-fields>${fields()}</div><p class="err" role="alert"></p></form>`,
      foot: html`<button type="button" class="q-btn" data-ok>保存</button><button type="button" class="q-btn ghost" data-x>取消</button>` });
    const f = $("form", m.el), err = $(".err", f), g = k => f.elements[k];
    if (g("_type")) g("_type").onchange = () => { type = g("_type").value; $("[data-fields]", f).innerHTML = String(fields()); };
    const submit = () => busy($("[data-ok]", m.el), async () => {
      const c = structuredClone(old || {}), stop = (t, k) => { err.textContent = t; g(k)?.focus(); }; err.textContent = "";
      if (!old) {
        const n = g("_name").value.trim();
        if (!/^[\u4e00-\u9fa5a-zA-Z0-9_-]+$/.test(n)) return stop("名称是空的，或者有不能用的符号", "_name");
        if (/_env$/.test(n)) return stop("以 _env 结尾的名称是留给环境变量的", "_name");
        if (Object.keys(CHANNELS).some(k => (upload[k]?.channels || []).some(x => x.name === n))) return stop("已经有同名的渠道了", "_name");
        Object.assign(c, { id: (upload[type].channels || []).length + 1, name: n, type, savePath: "database", enabled: true, fixed: false });
      }
      for (const [k, n, ty, o = {}] of FORM[type]) {
        if (old?.fixed && !o.free) continue;
        if (ty === "bool") c[k] = g(k).checked;
        else if (ty === "json") { try { c[k] = g(k).value.trim() ? JSON.parse(g(k).value) : {}; if (typeof c[k] !== "object" || !c[k] || Array.isArray(c[k])) throw 0; } catch { return stop("附加请求头不是正确的 JSON", k); } }
        else { c[k] = g(k).value.trim(); if (o.must && !c[k]) return stop(`${n}还没填`, k); }
      }
      if (HAS_QUOTA.includes(type)) c.quota = { enabled: g("quotaOn").checked, limitGB: Math.max(.1, +g("limitGB").value || 10), threshold: Math.min(100, Math.max(50, +g("threshold").value || 95)) };
      if (await commitUpload(u => { old ? u[type].channels[i] = c : u[type].channels.push(c); }, old ? `已保存 ${c.name}` : `已添加 ${c.name}`)) m.close();
    });
    $("[data-ok]", m.el).onclick = submit; f.onsubmit = e => { e.preventDefault(); submit(); };
  }
  body("s-ch").addEventListener("click", async e => {
    if (!upload) return; const r = e.target.closest(".ch"), t = r?.dataset.t, i = +r?.dataset.i;
    if (e.target.closest("[data-add]")) return channelDialog();
    if (e.target.closest("[data-edit]")) return channelDialog(t, i);
    if (e.target.closest("[data-rm]")) {
      const c = upload[t].channels[i], n = quota[c.name]?.fileCount || 0;
      const yes = await confirm({ title: `删除渠道「${c.name}」`, danger: true, okText: "删除渠道", typeToConfirm: n ? c.name : "", message: String(n ? html`<p>有 <b>${num(n)}</b> 个文件存在这里。删掉渠道后，这些文件的链接会打不开；原文件不会动。</p><p class="q-sub">只是不想再往里存的话，关掉左边的开关就行。</p>` : html`<p>渠道里没有文件，删掉不影响别的内容。</p>`) });
      if (yes) commitUpload(u => { u[t].channels.splice(i, 1); }, `已删除渠道 ${c.name}`);
    }
  });
  body("s-ch").addEventListener("change", e => {
    const t = e.target, r = t.closest(".ch");
    if (t.dataset.lb) return commitUpload(u => { u[t.dataset.lb].loadBalance = { ...u[t.dataset.lb].loadBalance, enabled: t.checked }; }, t.checked ? "已打开负载均衡" : "已关闭负载均衡");
    if (r && t.name === "on") { const c = upload[r.dataset.t].channels[+r.dataset.i]; commitUpload(u => { u[r.dataset.t].channels[+r.dataset.i].enabled = t.checked; }, `${t.checked ? "已启用" : "已停用"} ${c.name}`); }
  });
  load(["s-ch"], api("/api/manage/sysConfig/upload"), r => { upload = r; drawChannels(); drawPage(); drawOpen(); });

  /* ---------- 网站、上传默认值：只列新页面用得到的，其余原样保留 ---------- */
  const item = id => page.config.find(c => c.id === id) || {};
  const pv = id => { const c = item(id); return c.value ?? c.default ?? ""; };
  const pb = id => { const v = pv(id); return v === true || v === "true"; };
  function drawPage() {
    if (!page || !upload) return;
    fill("s-site", html`${row("网站标题", "浏览器标签上的名字", inp("siteTitle", pv("siteTitle")))}${row("图床名称", "左上角和登录页显示", inp("ownerName", pv("ownerName")))}${row("Logo 地址", "", inp("logoUrl", pv("logoUrl"), "https://"))}${row("网站图标地址", "", inp("siteIcon", pv("siteIcon"), "https://"))}
      ${row("链接前缀", "用 CDN 域名时填，留空用当前域名", inp("urlPrefix", pv("urlPrefix"), location.origin + "/file/"))}${row("公告", "显示在上传页顶部，支持 HTML。改了会再次弹出", html`<textarea class="in" data-k="announcement" rows="3">${pv("announcement")}</textarea>`)}`);
    const t = pv("defaultUploadChannel") || "telegram", names = (upload[t]?.channels || []).map(c => [c.name, c.name]);
    fill("s-up", html`<p class="q-sub">上传页一开始的选项。自己在上传页改过的，以自己的为准。</p>${row("存储类型", "", sel("defaultUploadChannel", t, Object.entries(CHANNELS)))}${row("渠道", "", sel("defaultChannelName", pv("defaultChannelName"), [["", "自动选择"], ...names]))}${row("目录", "以 / 开头，留空就是根目录", inp("defaultUploadFolder", pv("defaultUploadFolder"), "/"))}
      ${row("文件命名", "", sel("defaultUploadNameType", pv("defaultUploadNameType") || "default", [["default", "时间编号 + 原名"], ["index", "只用时间编号"], ["origin", "保留原名"], ["short", "8 位短链接"]]))}${row("压缩大图", "上传前在浏览器里压缩", tog("defaultCustomerCompress", pb("defaultCustomerCompress"), "压缩大图"))}
      ${row("超过多大才压缩", "MB，1–20", inp("defaultCompressBar", pv("defaultCompressBar") || 5, "", "number"))}${row("压缩到多大", "MB，不能超过上面的值", inp("defaultCompressQuality", pv("defaultCompressQuality") || 4, "", "number"))}${row("转成 WebP", "", tog("defaultConvertToWebp", pb("defaultConvertToWebp"), "转成 WebP"))}${row("提示已有目录", "访客填目录时能看到已有的目录名", tog("showDirectorySuggestions", pb("showDirectorySuggestions"), "提示已有目录"))}`);
  }
  const pageBind = { read: pv, write: (k, v) => { const c = page.config.find(c => c.id === k); if (c) c.value = typeof v === "number" ? String(v) : v; else page.config.push({ id: k, value: v }); }, save: savePage,
    check: (k, v) => k === "defaultCompressBar" && !(v >= 1 && v <= 20) ? "请填 1 到 20 之间的数" : k === "defaultCompressQuality" && !(v >= .5 && v <= (Number(pv("defaultCompressBar")) || 5)) ? "请填 0.5 到压缩阈值之间的数" : k === "urlPrefix" && v && !/^https?:\/\//.test(v) ? "请填以 http 开头的完整地址" : k === "defaultUploadFolder" && v && !v.startsWith("/") ? "请以 / 开头" : "",
    after: async k => {
      if (k === "defaultUploadChannel") { drawPage(); if (pv("defaultChannelName") && !(upload[pv(k)]?.channels || []).some(c => c.name === pv("defaultChannelName"))) { pageBind.write("defaultChannelName", ""); savePage().catch(fail); drawPage(); } }
      try { app.cfg = await api("/api/userConfig"); } catch { /* 下次打开页面会更新 */ }
    } };
  bind(body("s-site"), pageBind); bind(body("s-up"), pageBind);
  load(["s-site", "s-up"], api("/api/manage/sysConfig/page"), r => { page = r; drawPage(); });

  /* ---------- 登录、安全 ---------- */
  function drawSec() {
    const a = sec.auth, u = sec.upload, x = sec.access;
    fill("s-login", html`${row("管理员", a.admin._hasPassword ? `用户名 ${a.admin.adminUsername || "（没有设）"}，已设密码` : "没有设密码，任何人都能进后台", html`<button type="button" class="q-btn ${a.admin._hasPassword ? "ghost" : ""} sm" data-pw="admin">${a.admin._hasPassword ? "修改" : "设置密码"}</button>`)}
      ${row("上传密码", a.user._hasPassword ? "已设，访客要输入密码才能上传" : "没有设，任何人都能上传", html`<button type="button" class="q-btn ghost sm" data-pw="user">${a.user._hasPassword ? "修改" : "设置密码"}</button>`)}
      ${row("管理员保持登录", "天，从下次登录开始算", inp("access.adminSessionMaxAge", x.adminSessionMaxAge, "", "number"))}${row("访客保持登录", "天，从下次登录开始算", inp("access.userSessionMaxAge", x.userSessionMaxAge, "", "number"))}${row("只在 HTTPS 下保持登录", "网站用 https 打开时可以开", tog("access.sessionSecure", x.sessionSecure, "只在 HTTPS 下保持登录"))}`);
    const ip = u.ipQuery;
    fill("s-safe", html`${row("允许引用的域名", "防盗链。多个用逗号隔开，留空不限制", inp("access.allowedDomains", x.allowedDomains, "example.com"))}${row("白名单模式", "打开后，只有放行过的文件能访问", tog("access.whiteListMode", x.whiteListMode, "白名单模式"))}
      ${row("图片缩放", "链接后加 ?width=300 得到小图，用的是 Cloudflare 图片服务，超出免费额度会收费", tog("access.imageTransformEnabled", x.imageTransformEnabled, "图片缩放"))}${x.imageTransformEnabled ? row("允许的尺寸", "例如 300xauto,800x600，留空不限制", inp("access.imageTransformAllowedSizes", x.imageTransformAllowedSizes)) : ""}
      ${row("图片审查", "上传时检查，成人内容自动屏蔽", tog("upload.moderate.enabled", u.moderate.enabled, "图片审查"))}${u.moderate.enabled ? html`${row("审查服务", "", sel("upload.moderate.channel", u.moderate.channel, [["moderatecontent.com", "moderatecontent.com"], ["nsfwjs", "nsfwjs（自己搭建）"]]))}${u.moderate.channel === "nsfwjs" ? row("接口地址", "", inp("upload.moderate.nsfwApiPath", u.moderate.nsfwApiPath, "https://")) : row("API Key", "", pwd("upload.moderate.moderateContentApiKey", u.moderate.moderateContentApiKey))}` : ""}
      ${row("查询上传者归属地", "用自己的接口查 IP 所在地", tog("upload.ipQuery.enabled", ip.enabled, "查询上传者归属地"))}${ip.enabled ? html`${row("接口地址", "", inp("upload.ipQuery.customApi.url", ip.customApi.url, "https://"))}${row("请求参数", "每行一个，{ip} 会换成 IP", html`<textarea class="in" data-x="params" rows="2" spellcheck="false">${ip.customApi.params.map(p => `${p.key}=${p.value}`).join("\n")}</textarea>`)}${row("取哪些结果", "每行一个字段路径，例如 data.city", html`<textarea class="in" data-x="fields" rows="2" spellcheck="false">${ip.customApi.responseFields.join("\n")}</textarea>`)}` : ""}`);
  }
  const secBind = { read: k => get(sec, k), write: (k, v) => put(sec, k, v), save: saveSec,
    check: (k, v) => /MaxAge$/.test(k) && !(Number.isInteger(v) && v >= 1 && v <= 3650) ? "请填 1 到 3650 之间的整数" : "",
    after: k => { if (/enabled$|Enabled$|moderate\.channel$/.test(k)) drawSec(); } };
  bind(body("s-login"), secBind); bind(body("s-safe"), secBind);
  body("s-safe").addEventListener("change", async e => {
    const x = e.target.dataset.x; if (!x) return; const lines = e.target.value.split("\n").map(s => s.trim()).filter(Boolean), api_ = sec.upload.ipQuery.customApi, k = x === "params" ? "params" : "responseFields", old = api_[k];
    api_[k] = x === "params" ? lines.map(l => { const i = l.indexOf("="); return { key: i < 0 ? l : l.slice(0, i).trim(), value: i < 0 ? "" : l.slice(i + 1).trim() }; }) : lines;
    try { await saveSec(); toast("已保存"); } catch (err) { api_[k] = old; drawSec(); fail(err); }
  });
  body("s-login").addEventListener("click", e => {
    const who = e.target.closest("[data-pw]")?.dataset.pw; if (!who) return; const admin = who === "admin", has = sec.auth[who]._hasPassword;
    const m = modal({ title: admin ? "管理员账号" : "上传密码", cls: "form", body: html`<form>${admin ? html`<label class="field"><span>用户名</span><input class="in" name="u" value="${sec.auth.admin.adminUsername}" autocomplete="username"></label>` : ""}<label class="field"><span>新密码</span><input class="in" name="p" type="password" autocomplete="new-password" ${has ? raw('placeholder="不改就留空"') : ""}></label><label class="field"><span>再输一次</span><input class="in" name="p2" type="password" autocomplete="new-password"></label><p class="q-sub">改密码后，${admin ? "所有管理员登录" : "所有访客"}都要重新登录。</p><p class="err" role="alert"></p></form>`,
      foot: html`<button type="button" class="q-btn" data-ok>保存</button><button type="button" class="q-btn ghost" data-x>取消</button>${has && !admin ? html`<span class="grow"></span><button type="button" class="q-btn ghost red" data-clear>取消密码</button>` : ""}` });
    const f = $("form", m.el), err = $(".err", f);
    const send = async (part, msg) => {
      try {
        const r = await api("/api/manage/sysConfig/security", { json: { auth: { [who]: part }, upload: sec.upload, access: sec.access } }); m.close(); toast(msg); await refreshSession();
        if (r.adminPasswordChanged && !app.admin) return go("/adminLogin?next=/systemConfig");
        sec = await api("/api/manage/sysConfig/security"); drawSec();
      } catch (x) { err.textContent = x.message; }
    };
    const submit = () => busy($("[data-ok]", m.el), async () => {
      const p = f.p.value, u = admin ? f.u.value.trim() : ""; err.textContent = "";
      if (p !== f.p2.value) return void (err.textContent = "两次输入的密码不一样");
      if (!p && !(admin && has && u !== sec.auth.admin.adminUsername)) return void (err.textContent = has ? "没有改动" : "先填密码");
      await send(admin ? { adminUsername: u, adminPassword: p } : { authCode: p }, p ? "已改密码" : "已改用户名");
    });
    $("[data-ok]", m.el).onclick = submit; f.onsubmit = x => { x.preventDefault(); submit(); };
    const c = $("[data-clear]", m.el); if (c) c.onclick = async () => { if (await confirm({ title: "取消上传密码", danger: true, icon: "warn", okText: "取消密码", message: "<p>之后任何人打开网站都能上传文件。</p>" })) send({ _clear: true }, "已取消上传密码"); };
  });
  load(["s-login", "s-safe"], api("/api/manage/sysConfig/security"), r => { sec = r; drawSec(); });

  /* ---------- API 令牌 ---------- */
  const PERM = { upload: "上传", list: "查看列表", delete: "删除", manage: "管理" };
  let tokens = [];
  const loadTokens = () => load(["s-token"], api("/api/manage/apiTokens"), r => {
    tokens = r.tokens || [];
    fill("s-token", html`<p class="q-sub">给脚本或其他软件用，不需要管理员密码。</p>${tokens.map(t => { const dead = t.expiresAt && new Date(t.expiresAt) < Date.now(); return html`<div class="ch ${dead ? "off" : ""}" data-id="${t.id}"><button type="button" class="ch-main" data-tedit><b>${t.name}</b><span class="q-sub">${t.permissions.map(p => PERM[p] || p).join("、")} · ${dead ? "已过期" : t.expiresAt ? when(new Date(t.expiresAt)) + " 到期" : "不过期"} · ${t.token}</span></button><button type="button" class="icon-btn" data-tedit aria-label="编辑 ${t.name}" title="编辑">${ic("edit")}</button><button type="button" class="icon-btn" data-trm aria-label="删除 ${t.name}" title="删除">${ic("trash")}</button></div>`; })}<div class="s-act"><button type="button" class="q-btn ghost sm" data-tadd>${ic("plus")}新建令牌</button></div>`);
  });
  function tokenDialog(t) {
    const m = modal({ title: t ? `编辑 ${t.name}` : "新建令牌", cls: "form", body: html`<form>${t ? "" : html`<label class="field"><span>名称</span><input class="in" name="name" autocomplete="off"></label>`}<div class="field"><span>权限</span><div class="inline wrap">${Object.entries(PERM).map(([k, n]) => html`<label class="check"><input type="checkbox" name="perm" value="${k}" ${(t ? t.permissions.includes(k) : k === "upload") ? "checked" : ""}>${n}</label>`)}</div></div>
      <label class="field"><span>有效期</span><select class="in" name="exp">${t?.expiresAt ? html`<option value="keep">不改（${when(new Date(t.expiresAt))}）</option>` : ""}<option value="">不过期</option><option value="1">1 天</option><option value="7">7 天</option><option value="30">30 天</option><option value="90">90 天</option><option value="365">1 年</option></select></label><div class="field"><span>过期后自动删除</span>${sw("auto", t?.autoDelete, "过期后自动删除")}</div><p class="err" role="alert"></p></form>`,
      foot: html`<button type="button" class="q-btn" data-ok>${t ? "保存" : "创建"}</button><button type="button" class="q-btn ghost" data-x>取消</button>` });
    const f = $("form", m.el), err = $(".err", f);
    const submit = () => busy($("[data-ok]", m.el), async () => {
      const permissions = $$("[name=perm]:checked", f).map(x => x.value), v = f.exp.value, expiresAt = v === "keep" ? t.expiresAt : v ? new Date(Date.now() + v * 864e5).toISOString() : null, autoDelete = f.auto.checked;
      if (!t && !f.elements.name.value.trim()) return void (err.textContent = "先填一个名称"); if (!permissions.length) return void (err.textContent = "至少选一个权限");
      try {
        const r = await api("/api/manage/apiTokens", t ? { method: "PUT", json: { tokenId: t.id, permissions, expiresAt, autoDelete } } : { json: { name: f.elements.name.value.trim(), permissions, owner: "admin", expiresAt, autoDelete } });
        if (r.error) throw new Error(r.error); m.close(); loadTokens();
        if (t) return toast("已保存令牌");
        const n = modal({ title: "令牌已创建", body: html`<p>只显示这一次，关掉后就看不到了。</p><div class="inline"><input class="in mono" readonly value="${r.token}" aria-label="令牌"><button type="button" class="q-btn" data-c>复制</button></div><p class="q-sub">请求时加上请求头 Authorization: Bearer 令牌</p>`, foot: html`<button type="button" class="q-btn ghost" data-x>我存好了</button>` });
        $("[data-c]", n.el).onclick = () => copy(r.token, "已复制令牌");
      } catch (x) { err.textContent = x.message; }
    });
    $("[data-ok]", m.el).onclick = submit; f.onsubmit = e => { e.preventDefault(); submit(); };
  }
  body("s-token").addEventListener("click", async e => {
    const t = tokens.find(t => t.id === e.target.closest(".ch")?.dataset.id);
    if (e.target.closest("[data-tadd]")) return tokenDialog(); if (!t) return;
    if (e.target.closest("[data-tedit]")) return tokenDialog(t);
    if (e.target.closest("[data-trm]") && await confirm({ title: `删除令牌「${t.name}」`, danger: true, okText: "删除", message: "<p>正在用它的脚本会立刻失效，不能恢复。</p>" })) {
      try { const r = await api("/api/manage/apiTokens?id=" + encodeURIComponent(t.id), { method: "DELETE" }); if (r.error) throw new Error(r.error); toast(`已删除令牌 ${t.name}`); loadTokens(); } catch (x) { fail(x); }
    }
  });
  loadTokens();

  /* ---------- 对外接口 ---------- */
  function drawOpen() {
    if (!oth || !upload) return; const w = oth.webDAV, r = oth.randomImageAPI, b = oth.publicBrowse, cf = oth.cloudflareApiToken;
    fill("s-open", html`${row("公开浏览", b.enabled ? html`打开 <a href="/browse">/browse</a> 就能看` : "不用登录就能翻看图床里的文件", tog("publicBrowse.enabled", b.enabled, "公开浏览"))}${b.enabled ? row("开放哪些目录", "多个用逗号隔开，留空开放全部", inp("publicBrowse.allowedDir", b.allowedDir, "wallpaper,photos")) : ""}
      ${row("随机图片", r.enabled ? "访问 /random 随机返回一张图" : "提供一个随机返回图片的地址", tog("randomImageAPI.enabled", r.enabled, "随机图片"))}${r.enabled ? row("从哪些目录里选", "多个用逗号隔开，留空选全部", inp("randomImageAPI.allowedDir", r.allowedDir, "wallpaper")) : ""}
      ${row("WebDAV 访问", w.enabled ? `地址 ${location.origin}/dav` : "用文件管理器直接连接图床", tog("webDAV.enabled", w.enabled, "WebDAV 访问"))}${w.enabled ? html`${row("用户名", "", inp("webDAV.username", w.username))}${row("密码", "", pwd("webDAV.password", w.password))}${row("存到哪种渠道", "", sel("webDAV.uploadChannel", w.uploadChannel, [["", "默认"], ...Object.entries(CHANNELS)]))}${w.uploadChannel ? row("渠道", "", sel("webDAV.channelName", w.channelName, [["", "自动选择"], ...(upload[w.uploadChannel]?.channels || []).map(c => [c.name, c.name])])) : ""}` : ""}
      <h3>清除 Cloudflare 缓存</h3><p class="q-sub">填了之后，删除或屏蔽文件时会立刻清掉 CDN 上的副本。</p>${row("区域 ID", "", inp("cloudflareApiToken.CF_ZONE_ID", cf.CF_ZONE_ID))}${row("账号邮箱", "", inp("cloudflareApiToken.CF_EMAIL", cf.CF_EMAIL))}${row("API Key", "", pwd("cloudflareApiToken.CF_API_KEY", cf.CF_API_KEY))}
      <h3>其他</h3>${row("错误上报", "把出错信息发给原项目作者", tog("telemetry.enabled", oth.telemetry.enabled, "错误上报"))}`);
  }
  bind(body("s-open"), { read: k => get(oth, k), write: (k, v) => put(oth, k, v), save: k => { if (k === "webDAV.uploadChannel") oth.webDAV.channelName = ""; return saveOth(); }, after: k => { if (/enabled$|uploadChannel$/.test(k)) drawOpen(); } });
  load(["s-open"], api("/api/manage/sysConfig/others"), r => { oth = r; drawOpen(); });

  /* ---------- 数据 ---------- */
  fill("s-data", html`${row("备份", "下载全部文件记录和设置。不含图片本身，但含渠道密钥，请收好", html`<button type="button" class="q-btn ghost sm" data-d="backup">下载备份</button>`)}${row("恢复", "从备份文件写回记录和设置，同名的会被覆盖", html`<button type="button" class="q-btn ghost sm" data-d="restore">选择备份文件</button><input type="file" accept=".json,application/json" hidden>`)}${row("重建索引", "列表里少了文件或统计不对时用", html`<button type="button" class="q-btn ghost sm" data-d="index">重建</button>`)}<p class="q-sub" data-prog role="status"></p>`);
  const prog = t => { const p = $("[data-prog]", root); if (p) p.textContent = t; };
  async function records(value) {
    const out = []; let cursor = null;
    do { const p = new URLSearchParams({ limit: 1000 }); if (cursor) p.set("cursor", cursor); if (value) p.set("includeValue", "true"); const r = await api("/api/manage/batch/list?" + p); if (!r.success) throw new Error(r.error || "没有读到文件记录"); out.push(...r.records); cursor = r.nextCursor; prog(`正在读取记录，已有 ${num(out.length)} 条`); } while (cursor);
    return out;
  }
  async function rebuild() {
    const recs = await records(false), cfg = await api("/api/manage/batch/index/config").catch(() => ({})), parts = chunk(recs.sort((a, b) => (b.metadata?.TimeStamp || 0) - (a.metadata?.TimeStamp || 0)), cfg.chunkSize || 500), sessionId = `rebuild_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    for (const [i, data] of parts.entries()) {
      prog(`正在写入索引 ${i + 1} / ${parts.length}`);
      const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(data))), checksum = [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
      for (let t = 1; ; t++) { try { await api("/api/manage/batch/index/chunk", { json: { chunkId: String(i), sessionId, data, checksum } }); break; } catch (e) { if (t >= 3 || e.status === 401) throw e; await new Promise(r => setTimeout(r, 1000 * t)); } }
    }
    const r = await api("/api/manage/batch/index/finalize", { json: { sessionId, totalChunks: parts.length, totalFiles: recs.length } }); if (!r.success) throw new Error(r.error || "索引没有写完");
    return recs.length;
  }
  async function restore(file) {
    let j; try { j = JSON.parse(await file.text()); } catch { j = null; }
    if (!j?.data?.files) return toast("这不是图床的备份文件", { kind: "err" });
    const fs = Object.entries(j.data.files), st = Object.entries(j.data.settings || {});
    if (!await confirm({ title: "从备份恢复", danger: true, icon: "warn", okText: "恢复", typeToConfirm: "恢复", message: String(html`<p>备份时间：${j.timestamp ? when(j.timestamp) : "未知"}</p><p>会写入 <b>${num(fs.length)}</b> 条文件记录和 <b>${st.length}</b> 项设置，同名的会被覆盖，包括管理员密码。备份里没有的文件不会动。</p>`) })) return;
    let bad = 0;
    for (const [type, list] of [["files", fs], ["settings", st]]) { let n = 0; for (const c of chunk(list, 50)) { const r = await api("/api/manage/batch/restore/chunk", { json: { type, data: Object.fromEntries(c) } }); bad += r.failedCount || 0; prog(`正在恢复${type === "files" ? "文件记录" : "设置"} ${n += c.length} / ${list.length}`); } }
    // 恢复后登录可能失效，索引先建好再说
    try { await rebuild(); } catch (e) { return toast("已恢复记录，但重建索引失败", { sub: "请重新登录后点「重建」" }); }
    toast(bad ? `已恢复，另外 ${bad} 条失败` : `已恢复 ${num(fs.length)} 条记录和 ${st.length} 项设置`);
  }
  const task = (btn, fn) => busy(btn, async () => { try { await fn(); } catch (e) { fail(e); } finally { prog(""); } });
  $("#s-data input[type=file]", root).onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) task($("[data-d=restore]", root), () => restore(f)); };
  body("s-data").addEventListener("click", e => {
    const b = e.target.closest("[data-d]"); if (!b) return;
    if (b.dataset.d === "restore") return $("#s-data input[type=file]", root).click();
    if (b.dataset.d === "index") return task(b, async () => toast(`已重建索引，共 ${num(await rebuild())} 个文件`));
    task(b, async () => {
      const recs = await records(true), s = await api("/api/manage/batch/settings"); if (!s.success) throw new Error("设置没有读出来，备份已停止");
      const data = { timestamp: Date.now(), version: "2.7.7", data: { fileCount: recs.length, files: Object.fromEntries(recs.map(r => [r.id, { metadata: r.metadata, value: r.value || null }])), settings: s.settings } };
      const a = el(html`<a download="imgbed_backup_${new Date().toISOString().slice(0, 10)}.json"></a>`); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
      toast(`已下载备份，${num(recs.length)} 条记录`);
    });
  });
  return { destroy() { alive = false; } };
}

import { html, raw, el, $, $$, ic, api, toast, store, modal, busy, confirm, copy, metaSize, when, num, kind, baseName, encPath, linkOf, format, fmt, fmtSeg, dirs, dirError, cleanDir, pool, chunk } from "./util.js";

const PAGE = 60;
const TYPES = [["", "全部"], ["image", "图片"], ["video", "视频"], ["audio", "音频"], ["other", "其他"]];
const CH = { TelegramNew: "Telegram", Telegram: "Telegram", CloudflareR2: "Cloudflare R2", S3: "S3", Discord: "Discord", HuggingFace: "HuggingFace", WebDAV: "WebDAV", External: "外链" };
export const blocked = m => m?.ListType === "Block" || (m?.Label === "adult" && m?.ListType !== "White");
/** 后台看图：正常的走公开地址（能缓存），被屏蔽的带管理员身份取 */
export const srcOf = f => "/file/" + encPath(f.name) + (blocked(f.metadata) ? "?from=admin" : "");
document.addEventListener("error", e => {   // 图片取不到时换管理员身份再试一次，还不行就显示图标
  const i = e.target; if (i.tagName !== "IMG" || !i.dataset.k) return;
  if (!i.src.includes("from=admin")) i.src = i.src.split("?")[0] + "?from=admin"; else i.replaceWith(el(ic(i.dataset.k)));
}, true);
export const thumbOf = f => { const k = kind(f.name, f.metadata?.FileType); return k === "image" ? html`<img src="${srcOf(f)}" data-k="image" alt="" loading="lazy" decoding="async">` : ic(k); };

export default function (root, app) {
  const S = { dir: "", q: "", type: "", access: "", list: "", ch: "", label: "", tag: "", files: [], folders: [], total: 0, sel: new Set(), last: -1, view: store.get("filesView", "grid"), loading: false, ver: 0 };
  root.innerHTML = String(html`<div class="page">
    <div class="bar files-bar"><nav class="crumbs" aria-label="目录"></nav><span class="q-sub" data-count></span><span class="grow"></span>
      <label class="search">${ic("search")}<input class="in" type="search" placeholder="搜索文件名" aria-label="搜索文件名"></label></div>
    <div class="bar"><div class="q-seg sm" data-type role="group" aria-label="文件类型">${TYPES.map(([k, t]) => html`<button type="button" data-v="${k}" aria-current="${String(!k)}">${t}</button>`)}</div>
      <button type="button" class="q-btn ghost sm" data-filter aria-expanded="false">${ic("filter")}筛选<b class="n"></b></button><span class="grow"></span>
      <button type="button" class="icon-btn" data-reload aria-label="刷新" title="刷新">${ic("refresh")}</button>
      <div class="q-seg sm icons" data-view role="group" aria-label="显示方式"><button type="button" data-v="grid" aria-label="网格" title="网格" aria-current="${String(S.view === "grid")}">${ic("grid")}</button><button type="button" data-v="list" aria-label="列表" title="列表" aria-current="${String(S.view === "list")}">${ic("list")}</button></div></div>
    <div class="filters" hidden>
      <label>状态<select class="in" data-k="state"><option value="">全部</option><option value="a:normal">正常</option><option value="a:blocked">已屏蔽</option><option value="l:White">白名单</option></select></label>
      <label>渠道<select class="in" data-k="ch"><option value="">全部</option></select></label>
      <label>审查结果<select class="in" data-k="label"><option value="">全部</option><option value="normal">正常</option><option value="teen">疑似</option><option value="adult">成人内容</option></select></label>
      <label>标签<input class="in" data-k="tag" list="taglist" placeholder="多个用逗号隔开" autocomplete="off"><datalist id="taglist"></datalist></label>
      <button type="button" class="q-btn ghost sm" data-clearf>清除筛选</button></div>
    <div class="folders"></div><div class="files"></div>
    <div class="more"><button type="button" class="q-btn ghost" data-more hidden></button></div></div>
    <div class="selbar" role="toolbar" aria-label="批量操作"><b data-n></b><button type="button" class="link" data-all></button><span class="grow"></span>
      <button type="button" class="q-btn ghost sm" data-b="copy">${ic("copy")}<span>复制链接</span></button><button type="button" class="q-btn ghost sm" data-b="move">${ic("move")}<span>移动</span></button>
      <button type="button" class="q-btn ghost sm" data-b="tag">${ic("tag")}<span>标签</span></button><button type="button" class="q-btn ghost sm" data-b="block">${ic("ban")}<span>屏蔽</span></button>
      <button type="button" class="q-btn ghost sm" data-b="white">${ic("shield")}<span>放行</span></button><button type="button" class="q-btn ghost sm red" data-b="del">${ic("trash")}<span>删除</span></button>
      <button type="button" class="icon-btn" data-b="none" aria-label="取消选择" title="取消选择">${ic("err")}</button></div>`);
  const grid = $(".files", root), bar = $(".selbar", root), search = $("[type=search]", root);
  const link = f => linkOf(app.cfg.urlPrefix, f.name), nameOf = f => f.metadata?.FileName || baseName(f.name);
  const text = f => format(link(f), nameOf(f), fmt.get());

  /* ---------- 读取 ---------- */
  const filtering = () => !!(S.q || S.type || S.access || S.list || S.ch || S.label || S.tag);
  function query(start, count, extra = {}) {
    const p = new URLSearchParams({ start, count, dir: S.dir });
    if (filtering()) p.set("recursive", "true");
    // 后端会把 search 再解码一次，所以先编码，免得 % 出错
    for (const [k, v] of Object.entries({ search: S.q && encodeURIComponent(S.q), fileType: S.type, accessStatus: S.access, listType: S.list, channelName: S.ch, label: S.label, includeTags: S.tag, ...extra })) if (v) p.set(k, v);
    return api("/api/manage/list?" + p);
  }
  async function load(more) {
    const my = ++S.ver; S.loading = true;
    if (!more) { S.sel.clear(); S.last = -1; grid.className = "files loading"; drawSel(); }
    try {
      const r = await query(more ? S.files.length : 0, PAGE); if (my !== S.ver) return;
      S.files = more ? [...S.files, ...r.files.filter(f => !S.files.some(x => x.name === f.name))] : r.files;
      S.folders = filtering() ? [] : (r.directories || []).map(cleanDir).sort((a, b) => a.localeCompare(b, "zh"));
      S.total = filtering() ? r.totalCount : r.directFileCount ?? r.totalCount; S.all = r.totalCount;
      draw();
    } catch (e) {
      if (my !== S.ver) return;
      if (more) toast(e.message, { kind: "err" });
      else { grid.className = "files"; grid.innerHTML = String(html`${raw(Quiet.empty("warn", "文件没有加载出来：" + e.message))}<p class="center"><button type="button" class="q-btn ghost" data-reload>重试</button></p>`); }
    } finally { if (my === S.ver) S.loading = false; }
  }

  /* ---------- 画面 ---------- */
  function draw() {
    const parts = S.dir ? S.dir.split("/") : [];
    $(".crumbs", root).innerHTML = String(html`<a href="/dashboard">全部文件</a>${parts.map((p, i) => html`<i>/</i><a href="/dashboard?dir=${encodeURIComponent(parts.slice(0, i + 1).join("/"))}">${p}</a>`)}`);
    $("[data-count]", root).textContent = filtering() ? `找到 ${num(S.total)} 个` : S.folders.length ? `${num(S.total)} 个文件，连子目录共 ${num(S.all)} 个` : `${num(S.total)} 个文件`;
    $(".folders", root).innerHTML = String(html`${S.folders.map(d => html`<div class="folder"><a href="/dashboard?dir=${encodeURIComponent(d)}">${ic("folder")}<span>${baseName(d)}</span></a>
      <button type="button" class="icon-btn" data-fmove="${d}" aria-label="移动目录 ${baseName(d)}" title="移动">${ic("move")}</button><button type="button" class="icon-btn" data-fdel="${d}" aria-label="删除目录 ${baseName(d)}" title="删除">${ic("trash")}</button></div>`)}`);
    grid.className = "files " + S.view;
    grid.innerHTML = String(S.files.length ? html`${S.files.map(tile)}` : raw(Quiet.empty(filtering() ? "search" : "image", filtering() ? "没有符合条件的文件" : S.folders.length ? "这一层没有文件" : "这里还没有文件")));
    const m = $("[data-more]", root), left = S.total - S.files.length; m.hidden = left <= 0 || !S.files.length; m.textContent = `再加载 ${Math.min(PAGE, left)} 个`;
    drawSel();
  }
  const badge = m => blocked(m) ? html`<em class="tagx bad">已屏蔽</em>` : m?.ListType === "White" ? html`<em class="tagx ok">已放行</em>` : "";
  function tile(f, i) {
    const m = f.metadata || {}, on = S.sel.has(f.name), n = nameOf(f);
    return html`<div class="tile ${on ? "on" : ""}" data-i="${i}"><button type="button" class="t-open" aria-label="查看 ${n}"><span class="t-img">${thumbOf(f)}</span></button>
      <input type="checkbox" class="t-ck" ${on ? "checked" : ""} aria-label="选择 ${n}">${S.view === "grid" ? badge(m) : ""}
      <div class="t-info"><span class="t-name" title="${f.name}">${n}</span><span class="t-sub">${metaSize(m)}<span class="t-when"> · ${when(m.TimeStamp)}</span>${S.view === "list" ? html`<span class="t-ch"> · ${m.ChannelName || CH[m.Channel] || "—"}</span> ${badge(m)}` : ""}</span></div>
      <button type="button" class="icon-btn t-copy" aria-label="复制链接" title="复制链接">${ic("copy")}</button></div>`;
  }
  function drawSel() {
    const n = S.sel.size; bar.classList.toggle("show", n > 0); bar.inert = !n; root.firstElementChild.classList.toggle("selecting", n > 0);
    if (n) { $("[data-n]", bar).textContent = `已选 ${n} 个`; $("[data-all]", bar).textContent = n < S.files.length ? `选中已加载的 ${S.files.length} 个` : ""; }
    $$(".tile", grid).forEach(t => { const f = S.files[t.dataset.i], on = !!f && S.sel.has(f.name); t.classList.toggle("on", on); $(".t-ck", t).checked = on; });
  }
  function pick(i, shift) {
    const f = S.files[i], on = !S.sel.has(f.name);
    if (shift && S.last >= 0) { const [a, b] = [S.last, i].sort((x, y) => x - y); for (let k = a; k <= b; k++) S.sel.add(S.files[k].name); }
    else on ? S.sel.add(f.name) : S.sel.delete(f.name);
    S.last = i; drawSel();
  }
  const drop = ids => { const x = new Set(ids); S.files = S.files.filter(f => !x.has(f.name)); S.total -= x.size; S.all -= x.size; ids.forEach(i => S.sel.delete(i)); S.last = -1; draw(); if (!S.files.length && S.total > 0) load(); };
  const picked = () => S.files.filter(f => S.sel.has(f.name));

  /* ---------- 操作 ---------- */
  const listNames = fs => html`<ul class="names">${fs.slice(0, 6).map(f => html`<li>${nameOf(f)}</li>`)}${fs.length > 6 ? html`<li>还有 ${fs.length - 6} 个</li>` : ""}</ul>`;
  const step = t => (d, n) => { if (n > 1 && d < n) toast(`正在${t} ${d} / ${n}`, { ms: 60000 }); };
  function report(verb, okN, bad) {
    if (!bad.length) toast(`已${verb} ${okN} 个`);
    else toast(okN ? `已${verb} ${okN} 个，另外 ${bad.length} 个失败` : `${verb}失败`, { sub: bad[0].error, kind: okN ? "warn" : "err" });
  }
  async function removeIds(ids) {   // 免费版 Worker 单次请求能调用的外部接口有限，每批少放一些
    const ok = [], bad = [], say = step("删除"); let d = 0;
    for (const c of chunk(ids, 10)) {
      try { const r = await api("/api/manage/delete/batch", { json: { fileIds: c } }); ok.push(...r.deleted); bad.push(...r.failed.map(x => ({ item: x.fileId, error: x.error === "Delete file failed" ? "存储渠道没有删掉这个文件" : x.error }))); }
      catch (e) { bad.push(...c.map(item => ({ item, error: e.message }))); }
      say(d += c.length, ids.length);
    }
    return { ok, bad };
  }
  async function del(fs) {
    const yes = await confirm({ title: `删除 ${fs.length} 个文件`, danger: true, okText: "删除", message: String(html`${listNames(fs)}<p class="q-sub">存储里的原文件会一起删掉，链接立刻失效，不能撤回。</p>`) });
    if (!yes) return false;
    const r = await removeIds(fs.map(f => f.name)); drop(r.ok); report("删除", r.ok.length, r.bad); return !r.bad.length;
  }
  async function setList(fs, how) {
    const r = await pool(fs, 3, async f => { await api(`/api/manage/${how}/${encPath(f.name)}`); f.metadata.ListType = how === "block" ? "Block" : "White"; return f; }, step(how === "block" ? "屏蔽" : "放行"));
    draw();
    if (!r.bad.length && how === "block") toast(`已屏蔽 ${r.ok.length} 个`, { sub: "链接打开会显示屏蔽图", action: { label: "取消屏蔽", fn: () => setList(r.ok, "white") } });
    else report(how === "block" ? "屏蔽" : "放行", r.ok.length, r.bad);
  }
  function moveDialog(title, from, run) {
    const m = modal({ title, body: html`<label class="field col"><span>移到哪个目录</span><input class="in" name="to" placeholder="留空就是根目录" autocomplete="off" value="${from}" autofocus><small class="err"></small></label><div class="dirlist" role="listbox" aria-label="已有目录"></div><p class="q-sub">移动后链接会变，旧链接不能再用。</p>`,
      foot: html`<button type="button" class="q-btn" data-ok>移动</button><button type="button" class="q-btn ghost" data-x>取消</button>` });
    const inp = $("[name=to]", m.el); let all = [], typed = false;
    const show = () => { const q = typed ? cleanDir(inp.value).toLowerCase() : ""; $(".dirlist", m.el).innerHTML = String(html`<button type="button" data-d="">根目录</button>${all.filter(d => d.toLowerCase().includes(q)).slice(0, 200).map(d => html`<button type="button" data-d="${d}">${d}</button>`)}`); };
    dirs(true).then(d => { all = d; show(); }); show(); inp.select();
    inp.oninput = () => { typed = true; $(".err", m.el).textContent = dirError(inp.value); show(); };
    $(".dirlist", m.el).onclick = e => { const b = e.target.closest("[data-d]"); if (b) { inp.value = b.dataset.d; $(".err", m.el).textContent = ""; } };
    inp.onkeydown = e => { if (e.key === "Enter") $("[data-ok]", m.el).click(); };
    $("[data-ok]", m.el).onclick = e => { const to = cleanDir(inp.value); if (dirError(to)) return; busy(e.currentTarget, async () => { if (await run(to) !== false) m.close(); }); };
  }
  const moveOne = (id, to) => api(`/api/manage/move/${encPath(id)}?dist=${encodeURIComponent(to)}`);
  function move(fs, after) {
    moveDialog(`移动 ${fs.length} 个文件`, S.dir, async to => {
      const go = fs.filter(f => cleanDir(f.name.split("/").slice(0, -1).join("/")) !== to);
      if (!go.length) { toast("没有移动，文件已经在这个目录里"); return false; }
      const r = await pool(go, 3, async f => { await moveOne(f.name, to); return f.name; }, step("移动"));
      filtering() ? load() : drop(r.ok); report("移动", r.ok.length, r.bad); after && after();
    });
  }
  const inDir = async d => (await api("/api/manage/list?" + new URLSearchParams({ dir: d, count: -1, recursive: "true" }))).files;
  async function delFolder(d) {
    let fs; try { fs = await inDir(d); } catch (e) { return toast(e.message, { kind: "err" }); }
    const yes = await confirm({ title: `删除目录「${baseName(d)}」`, danger: true, okText: `删除 ${fs.length} 个文件`, typeToConfirm: fs.length > 20 ? baseName(d) : "", message: String(html`<p>里面的 ${num(fs.length)} 个文件（包括子目录）都会删掉：</p>${listNames(fs)}<p class="q-sub">存储里的原文件会一起删掉，不能撤回。</p>`) });
    if (!yes) return;
    const r = await removeIds(fs.map(f => f.name)); if (!r.bad.length) { S.folders = S.folders.filter(x => x !== d); S.all -= r.ok.length; draw(); } else load();
    report("删除", r.ok.length, r.bad);
  }
  function moveFolder(d) {
    const parent = d.split("/").slice(0, -1).join("/"), name = baseName(d);
    moveDialog(`移动目录「${name}」`, parent, async to => {
      if (to === parent) { toast("没有移动，目录已经在这里"); return false; }
      if (to === d || to.startsWith(d + "/")) { toast("不能把目录移到它自己里面"); return false; }
      const fs = await inDir(d);
      const r = await pool(fs, 3, async f => { const rel = f.name.slice(d.length + 1).split("/").slice(0, -1).join("/"); await moveOne(f.name, [to, name, rel].filter(Boolean).join("/")); return f.name; }, step("移动"));
      if (!r.bad.length) { S.folders = S.folders.filter(x => x !== d); S.all -= r.ok.length; draw(); } else load();
      report("移动", r.ok.length, r.bad);
    });
  }
  const splitTags = s => [...new Set(String(s).split(/[,，\s]+/).map(t => t.replace(/^#/, "").toLowerCase()).filter(Boolean))];
  const badTag = ts => ts.find(t => !/^[\w\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af-]+$/.test(t));
  const suggest = (id, scope) => api("/api/manage/tags/autocomplete?limit=100").then(r => { const d = $("#" + id, scope); if (d) d.innerHTML = String(html`${(r.tags || []).map(t => html`<option value="${t}">`)}`); }).catch(() => {});
  function tagDialog(fs) {
    const has = [...new Set(fs.flatMap(f => f.metadata?.Tags || []))];
    const m = modal({ title: `给 ${fs.length} 个文件改标签`, body: html`<div class="q-seg sm" data-act><button type="button" data-v="add" aria-current="true">加上</button><button type="button" data-v="remove" aria-current="false">去掉</button><button type="button" data-v="set" aria-current="false">全部换成</button></div>
      <label class="field col"><span>标签，多个用逗号隔开</span><input class="in" name="tags" list="tl2" autocomplete="off" autofocus><datalist id="tl2"></datalist><small class="err"></small></label>${has.length ? html`<div class="chips">${has.map(t => html`<button type="button" class="chip" data-t="${t}">${t}</button>`)}</div>` : ""}`,
      foot: html`<button type="button" class="q-btn" data-ok>保存</button><button type="button" class="q-btn ghost" data-x>取消</button>` });
    const inp = $("[name=tags]", m.el); suggest("tl2", m.el);
    m.el.addEventListener("click", e => { const c = e.target.closest("[data-t]"); if (c) inp.value = [...new Set([...splitTags(inp.value), c.dataset.t])].join(", "); });
    $("[data-ok]", m.el).onclick = e => busy(e.currentTarget, async () => {
      const tags = splitTags(inp.value), action = $("[data-act] [aria-current=true]", m.el).dataset.v, bad = badTag(tags), err = $(".err", m.el);
      if (bad) return void (err.textContent = `「${bad}」里有不能用的符号，只能用文字、数字、- 和 _`);
      if (!tags.length && action !== "set") return void (err.textContent = "先填一个标签");
      let n = 0; const fails = [];
      for (const c of chunk(fs, 20)) {
        try {
          const r = await api("/api/manage/tags/batch", { json: { fileIds: c.map(f => f.name), action, tags } }); n += r.updated; (r.errors || []).forEach(x => fails.push({ error: x.error }));
          const gone = new Set((r.errors || []).map(x => x.fileId));
          c.filter(f => !gone.has(f.name)).forEach(f => { const o = f.metadata.Tags || []; f.metadata.Tags = action === "set" ? tags : action === "add" ? [...new Set([...o, ...tags])] : o.filter(t => !tags.includes(t.toLowerCase())); });
        } catch (x) { fails.push({ error: x.message }); }
      }
      m.close(); report("修改标签", n, fails);
    });
  }

  /* ---------- 详情 ---------- */
  function detail(i) {
    let f = S.files[i], moved = false;
    const m = modal({ title: "文件详情", wide: true, cls: "detail", body: html`<div class="d-wrap"></div>` }), box = $(".d-wrap", m.el);
    function show() {
      f = S.files[i]; const x = f.metadata || {}, k = kind(f.name, x.FileType), src = srcOf(f), tags = x.Tags || [];
      $("h3", m.el).textContent = nameOf(f);
      const rows = [["大小", metaSize(x) + (x.Width ? ` · ${x.Width} × ${x.Height}` : "")], ["类型", x.FileType || "—"], ["上传时间", when(x.TimeStamp)], ["渠道", [CH[x.Channel] || x.Channel, x.ChannelName !== x.Channel && x.ChannelName].filter(Boolean).join(" · ") || "—"], ["上传者", x.UploadIP ? x.UploadIP + (x.UploadAddress && x.UploadAddress !== "未知" ? ` · ${x.UploadAddress}` : "") : "—"],
        ["状态", blocked(x) ? "已屏蔽" : x.ListType === "White" ? "已放行" : "正常"], ...(x.Label && !["None", "everyone"].includes(x.Label) ? [["审查结果", x.Label === "adult" ? "成人内容" : "疑似"]] : [])];
      box.innerHTML = String(html`<div class="d-view">${k === "image" ? html`<img src="${src}" data-k="image" alt="${nameOf(f)}">` : k === "video" ? html`<video src="${src}" controls preload="metadata"></video>` : k === "audio" ? html`<audio src="${src}" controls preload="metadata"></audio>` : html`<span class="d-ic">${ic("file")}</span>`}
          ${i > 0 ? html`<button type="button" class="d-nav l" data-go="-1" aria-label="上一个">${ic("left")}</button>` : ""}${i < S.files.length - 1 ? html`<button type="button" class="d-nav r" data-go="1" aria-label="下一个">${ic("right")}</button>` : ""}</div>
        <div class="d-info"><div class="d-link">${fmtSeg()}<div class="inline"><input class="in" readonly data-link aria-label="链接" value="${text(f)}"><button type="button" class="q-btn" data-copy>复制</button></div></div>
          <form data-f="rename" class="field col"><label for="d-id">路径和文件名</label><div class="inline"><input class="in" id="d-id" value="${f.name}" autocomplete="off" spellcheck="false"><button class="q-btn ghost" hidden>改名</button></div><small class="q-sub" hidden>改名后链接会变，旧链接不能再用</small></form>
          <form data-f="name" class="field col"><label for="d-name">显示名称</label><div class="inline"><input class="in" id="d-name" value="${x.FileName || ""}" autocomplete="off"><button class="q-btn ghost" hidden>保存</button></div></form>
          <form data-f="tags" class="field col"><label for="d-tags">标签</label><div class="inline"><input class="in" id="d-tags" value="${tags.join(", ")}" placeholder="多个用逗号隔开" autocomplete="off"><button class="q-btn ghost" hidden>保存</button></div></form>
          <dl>${rows.map(([a, b]) => html`<dt>${a}</dt><dd>${b}</dd>`)}</dl>
          <div class="d-acts"><a class="q-btn ghost sm" href="${src}" target="_blank" rel="noopener">${ic("open")}打开</a><a class="q-btn ghost sm" href="${src}" download="${nameOf(f)}">${ic("save")}下载</a><button type="button" class="q-btn ghost sm" data-a="move">${ic("move")}移动</button>
            ${blocked(x) ? html`<button type="button" class="q-btn ghost sm" data-a="white">${ic("shield")}取消屏蔽</button>` : html`<button type="button" class="q-btn ghost sm" data-a="block">${ic("ban")}屏蔽</button>${x.ListType === "White" ? "" : html`<button type="button" class="q-btn ghost sm" data-a="white">${ic("shield")}放行</button>`}`}
            <button type="button" class="q-btn ghost sm red" data-a="del">${ic("trash")}删除</button></div></div>`);
    }
    show();
    const nav = d => { if (S.files[i + d]) { i += d; show(); } };
    const onFmt = () => { const l = $("[data-link]", box); if (l) l.value = text(f); $$("[data-fmt] [data-f]", box); };
    document.addEventListener("fmt", onFmt);
    const key = e => { if (!m.el.isConnected) return document.removeEventListener("keydown", key), document.removeEventListener("fmt", onFmt); if (e.target.matches("input,textarea,video,audio") || $$(".q-overlay").pop() !== m.el) return; if (e.key === "ArrowLeft") nav(-1); if (e.key === "ArrowRight") nav(1); };
    document.addEventListener("keydown", key);
    box.addEventListener("input", e => { const fm = e.target.closest("form"); if (!fm) return; const ch = e.target.value.trim() !== e.target.defaultValue; $("button", fm).hidden = !ch; const s = $("small", fm); if (s) s.hidden = !ch; });
    box.addEventListener("submit", e => {
      e.preventDefault(); const fm = e.target, v = $("input", fm).value.trim(), btn = $("button", fm); if (btn.hidden) return;
      busy(btn, async () => {
        try {
          if (fm.dataset.f === "rename") {
            const id = cleanDir(v), bad = !id ? "文件名不能是空的" : dirError(id); if (bad) return toast(bad.replace("目录", "文件名"), { kind: "warn" });
            const r = await api("/api/manage/rename/" + encPath(f.name), { json: { newFileId: id } }); S.sel.delete(f.name);
            f.name = r.newFileId || id; if (r.metadata) f.metadata = r.metadata; moved = true; toast("已改名", { sub: "旧链接不能再用了" });
          } else if (fm.dataset.f === "name") {
            const r = await api("/api/manage/metadata/" + encPath(f.name), { method: "PATCH", json: { FileName: v } }); f.metadata = r.metadata || { ...f.metadata, FileName: v }; toast("已保存显示名称");
          } else {
            const tags = splitTags(v), bad = badTag(tags); if (bad) return toast(`「${bad}」里有不能用的符号`, { kind: "warn" });
            await api("/api/manage/tags/" + encPath(f.name), { json: { action: "set", tags } }); f.metadata.Tags = tags; toast("已保存标签");
          }
          show(); draw();
        } catch (x) { toast(x.message, { kind: "err" }); }
      });
    });
    box.addEventListener("click", async e => {
      const t = e.target, g = t.closest("[data-go]"), a = t.closest("[data-a]")?.dataset.a;
      if (g) return nav(+g.dataset.go);
      if (t.closest("[data-copy]")) return copy(text(f));
      if (a === "move") return move([f], () => { moved ? load() : 0; m.close(); });
      if (a === "del") { if (await del([f])) { if (S.files.length) { i = Math.min(i, S.files.length - 1); show(); } else m.close(); } return; }
      if (a) { await setList([f], a); if (m.el.isConnected) show(); }
    });
  }

  /* ---------- 事件 ---------- */
  root.addEventListener("click", e => {
    const t = e.target, tl = t.closest(".tile");
    if (tl) {
      const i = +tl.dataset.i;
      if (t.closest(".t-ck")) return pick(i, e.shiftKey);
      if (t.closest(".t-copy")) return copy(text(S.files[i]));
      if (S.sel.size || e.ctrlKey || e.metaKey || e.shiftKey) return pick(i, e.shiftKey);
      return detail(i);
    }
    const b = t.closest("[data-b]")?.dataset.b;
    if (b) {
      const fs = picked();
      if (b === "none") { S.sel.clear(); drawSel(); } else if (b === "copy") copy(fs.map(text).join("\n"), `已复制 ${fs.length} 个链接`);
      else if (b === "del") del(fs); else if (b === "move") move(fs); else if (b === "tag") tagDialog(fs); else setList(fs, b);
      return;
    }
    if (t.closest("[data-all]")) { S.files.forEach(f => S.sel.add(f.name)); return drawSel(); }
    if (t.closest("[data-fdel]")) return delFolder(t.closest("[data-fdel]").dataset.fdel);
    if (t.closest("[data-fmove]")) return moveFolder(t.closest("[data-fmove]").dataset.fmove);
    if (t.closest("[data-more]")) return busy(t.closest("[data-more]"), () => load(true));
    if (t.closest("[data-reload]")) return load();
    const v = t.closest("[data-view] button"); if (v) { S.view = v.dataset.v; store.set("filesView", S.view); return S.files.length ? draw() : 0; }
    const y = t.closest("[data-type] button"); if (y) { S.type = y.dataset.v; return load(); }
    if (t.closest("[data-filter]")) {
      const p = $(".filters", root), open = p.hidden, btn = t.closest("[data-filter]"); btn.setAttribute("aria-expanded", String(open));
      if (open && !p.dataset.ready) {
        p.dataset.ready = "1"; suggest("taglist", p);
        api("/api/channels?includeDisabled=true").then(c => { $("[data-k=ch]", p).append(...Object.values(c).flat().map(x => new Option(`${x.name}（${CH[x.type]}）`, `${x.type}:${x.name}`)), new Option("外链", "External:External")); }).catch(() => {});
      }
      return open ? Quiet.slide(p, true, () => { p.hidden = false; }) : Quiet.slide(p, false, () => {}, () => { p.hidden = true; });
    }
    if (t.closest("[data-clearf]")) { $$(".filters .in", root).forEach(x => { x.value = ""; }); return readFilters(); }
  });
  function readFilters() {
    const g = k => $(`.filters [data-k=${k}]`, root).value, st = g("state");
    S.access = st.startsWith("a:") ? st.slice(2) : ""; S.list = st.startsWith("l:") ? st.slice(2) : ""; S.ch = g("ch"); S.label = g("label"); S.tag = splitTags(g("tag")).join(",");
    const n = [st, S.ch, S.label, S.tag].filter(Boolean).length; $("[data-filter] .n", root).textContent = n || "";
    load();
  }
  $(".filters", root).addEventListener("change", readFilters);
  let tm; search.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => { const q = search.value.trim(); if (q !== S.q) { S.q = q; load(); } }, 350); });
  const keys = e => {
    if ($(".q-overlay")) return; const typing = e.target.matches("input:not([type=checkbox]),textarea,select");
    if (e.key === "Escape" && S.sel.size) { S.sel.clear(); drawSel(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && !typing && S.files.length) { e.preventDefault(); S.files.forEach(f => S.sel.add(f.name)); drawSel(); }
    else if (e.key === "/" && !typing) { e.preventDefault(); search.focus(); }
  };
  document.addEventListener("keydown", keys);
  function update() { S.dir = cleanDir(new URLSearchParams(location.search).get("dir")); S.q = search.value = ""; return load(); }
  update();
  return { update, destroy() { S.ver++; document.removeEventListener("keydown", keys); } };
}

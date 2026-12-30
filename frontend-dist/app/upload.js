import { html, raw, el, $, ic, api, toast, store, modal, busy, copy, size, when, kind, format, fmt, fmtSeg, dirs, dirError, cleanDir, sw } from "./util.js";
import * as up from "./uploader.js";

const PAGE = 20;
const NAMING = [["default", "时间编号 + 原名"], ["index", "只用时间编号"], ["origin", "保留原名"], ["short", "8 位短链接"]];

export default function (root, app) {
  let shown = PAGE, channels = null, batchFrom = up.done.length;
  root.innerHTML = String(html`<div class="page narrow">
    ${notice(app.cfg)}
    <section class="drop" tabindex="0" role="button" aria-label="选择文件上传">
      ${ic("send")}<b class="mouse">把文件拖到这里，或点击选择</b><span class="q-sub mouse">也可以直接粘贴截图。支持拖入整个文件夹</span><b class="touch">点这里选择文件</b>
      <input type="file" multiple hidden></section>
    <div class="under-drop"><button type="button" class="q-btn ghost sm" data-url>${ic("link")}从链接上传</button>
      <label class="check"><input type="checkbox" name="autoCopy" ${up.options().autoCopy ? "checked" : ""}>传完自动复制链接</label></div>
    <details class="q-details opts"><summary><span class="sum"></span></summary><div class="opt-body"></div></details>
    <section class="results"><div class="bar"><h2>最近上传</h2><span class="q-sub" data-count></span><span class="grow"></span>${fmtSeg()}</div>
      <div data-jobs></div><div data-hist></div>
      <div class="more"><button type="button" class="q-btn ghost sm" data-more hidden>再显示 ${PAGE} 个</button><button type="button" class="q-btn ghost sm" data-clear hidden>清空记录</button></div></section></div>`);
  const drop = $(".drop", root), input = $("input[type=file]", drop), jobBox = $("[data-jobs]", root), histBox = $("[data-hist]", root);

  /* ---------- 选项 ---------- */
  function summary() {
    const o = up.options();
    const where = up.CHANNELS[o.channel] || o.channel;
    $(".sum", root).textContent = [`存到 ${o.channelName ? `${o.channelName}（${where}）` : where}`, o.folder ? "/" + o.folder : "根目录", NAMING.find(n => n[0] === o.naming)?.[1],
      o.webp ? "转成 WebP" : "", o.compress ? `超过 ${o.bar} MB 压缩` : "不压缩"].filter(Boolean).join(" · ");
  }
  function drawOpts() {
    const o = up.options(), cur = o.channel + ":" + o.channelName;
    const groups = Object.entries(up.CHANNELS).filter(([k]) => channels ? channels[k]?.length : k === o.channel);
    $(".opt-body", root).innerHTML = String(html`
      <label class="field"><span>存储渠道</span><select class="in" name="channel">${groups.map(([k, t]) => html`<optgroup label="${t}">
        ${(channels?.[k]?.length ?? 0) !== 1 || cur === k + ":" ? html`<option value="${k}:" ${cur === k + ":" ? "selected" : ""}>${t} · 自动选择</option>` : ""}
        ${(channels?.[k] || (o.channelName ? [{ name: o.channelName }] : [])).map(c => html`<option value="${k}:${c.name}" ${cur === k + ":" + c.name ? "selected" : ""}>${c.name}</option>`)}</optgroup>`)}</select></label>
      <label class="field"><span>目录</span><input class="in" name="folder" list="dirlist" placeholder="留空就是根目录，例如 photos/2026" value="${o.folder}" autocomplete="off"><datalist id="dirlist"></datalist><small class="err"></small></label>
      <label class="field"><span>文件命名</span><select class="in" name="naming">${NAMING.map(([k, t]) => html`<option value="${k}" ${o.naming === k ? "selected" : ""}>${t}</option>`)}</select></label>
      <div class="field"><span>压缩大图</span><div class="inline">${sw("compress", o.compress, "压缩大图")}<span class="q-sub">超过</span><input class="in num" type="number" name="bar" min="1" max="20" step="1" value="${o.bar}" aria-label="压缩阈值 MB" ${o.compress ? "" : "disabled"}><span class="q-sub">MB 就压到</span><input class="in num" type="number" name="target" min="0.5" max="${o.bar}" step="0.5" value="${o.target}" aria-label="压缩目标 MB" ${o.compress ? "" : "disabled"}><span class="q-sub">MB</span></div></div>
      <div class="field"><span>其他</span><div class="inline wrap"><label class="check"><input type="checkbox" name="webp" ${o.webp ? "checked" : ""}>图片转成 WebP</label>
        <label class="check"><input type="checkbox" name="retry" ${o.retry ? "checked" : ""}>出错时自动换渠道</label>
        ${o.channel === "telegram" ? html`<label class="check"><input type="checkbox" name="tgCompress" ${o.tgCompress ? "checked" : ""}>让 Telegram 压缩图片</label>` : ""}</div></div>
      <div class="field"><span></span><div><button type="button" class="q-btn ghost sm" data-reset>恢复默认</button></div></div>`);
    if (app.cfg.showDirectorySuggestions !== false || app.admin) dirs().then(l => { const d = $("#dirlist", root); if (d) d.innerHTML = String(html`${l.map(x => html`<option value="${x}">`)}`); });
    summary();
  }
  $(".opt-body", root).addEventListener("change", e => {
    const t = e.target, n = t.name, o = up.options();
    if (n === "channel") { const i = t.value.indexOf(":"); up.setOption({ channel: t.value.slice(0, i), channelName: t.value.slice(i + 1) }); return drawOpts(); }
    if (n === "folder") {
      const bad = dirError(t.value); t.closest(".field").querySelector(".err").textContent = bad;
      if (!bad) { up.setOption({ folder: cleanDir(t.value) }); t.value = cleanDir(t.value); }
    } else if (n === "bar" || n === "target") {
      const bar = n === "bar" ? Math.min(20, Math.max(1, +t.value || 5)) : o.bar;
      up.setOption({ bar, target: Math.min(bar, Math.max(.5, n === "target" ? +t.value || 4 : o.target)) }); return drawOpts();
    } else if (t.type === "checkbox") { up.setOption({ [n]: t.checked }); if (n === "compress") return drawOpts(); }
    else up.setOption({ [n]: t.value });
    summary();
  });
  drawOpts();
  api("/api/channels").then(c => {
    channels = c; const o = up.options();
    // 记住的渠道已经被删掉或停用，就退回可用的
    if (!c[o.channel]?.length) { const k = Object.keys(up.CHANNELS).find(k => c[k]?.length); if (k) up.setOption({ channel: k, channelName: "" }); }
    else if (o.channelName && !c[o.channel].some(x => x.name === o.channelName)) up.setOption({ channelName: "" });
    if (root.isConnected) drawOpts();
  }).catch(() => {});

  /* ---------- 列表 ---------- */
  const thumb = (name, src) => { const k = kind(name); return html`<span class="thumb">${k === "image" && src ? html`<img src="${src}" alt="" loading="lazy" decoding="async">` : ic(k)}</span>`; };
  const STATE = { wait: "排队中", prep: "正在处理图片", merge: "正在合并" };
  function jobRow(j) {
    const run = j.state !== "err";
    return html`<div class="u-row" data-job="${j.id}">${thumb(j.name, j.thumb)}<div class="u-main"><div class="u-name">${j.name}</div>
      <div class="u-sub ${run ? "" : "bad"}">${run ? (STATE[j.state] || `${j.pct}% · ${size(j.file.size)}`) : j.err}</div>${run ? html`<div class="prog"><i style="width:${j.state === "merge" ? 100 : j.pct}%"></i></div>` : ""}</div>
      ${run ? "" : html`<button type="button" class="q-btn sm" data-retry>重试</button>`}<button type="button" class="icon-btn" data-cancel aria-label="${run ? "取消上传" : "移除"}" title="${run ? "取消上传" : "移除"}">${ic("err")}</button></div>`;
  }
  function putJob(j) {
    const now = $(`[data-job="${j.id}"]`, jobBox);
    if (now && now.dataset.s === j.state && j.state === "up") { $(".u-sub", now).textContent = `${j.pct}% · ${size(j.file.size)}`; $(".prog i", now).style.width = j.pct + "%"; return; }
    const n = el(jobRow(j)); n.dataset.s = j.state; now ? now.replaceWith(n) : jobBox.append(n);
  }
  histBox.addEventListener("error", e => { if (e.target.tagName === "IMG") e.target.replaceWith(el(ic("image"))); }, true);
  const blobOf = url => up.done.find(d => d.rec.url === url)?.thumb;
  function drawHist() {
    const all = store.get("uploadHistory", []), list = all.map((r, i) => ({ ...r, i })).reverse(), batch = up.done.length - batchFrom;
    histBox.innerHTML = String(html`${list.slice(0, shown).map(r => html`<div class="u-row" data-i="${r.i}">${thumb(r.name, blobOf(r.url) || r.url)}<div class="u-main"><a class="u-name" href="${/^https?:/.test(r.url) ? r.url : "#"}" target="_blank" rel="noopener">${r.name}</a><div class="u-sub">${when(r.time)}</div></div>
      <button type="button" class="icon-btn quiet" data-del aria-label="从记录里移除" title="从记录里移除">${ic("err")}</button><button type="button" class="q-btn ghost sm" data-copy>${ic("copy")}复制</button></div>`)}
      ${!list.length && !up.jobs.length ? raw(Quiet.empty("image", "还没有上传记录")) : ""}`);
    $("[data-count]", root).innerHTML = String(batch > 1 ? html`<button type="button" class="link" data-copyall>复制刚传完的 ${batch} 个</button>` : list.length ? html`共 ${list.length} 个` : "");
    $("[data-more]", root).hidden = list.length <= shown; $("[data-clear]", root).hidden = !list.length;
  }
  const text = r => format(r.url, r.name, fmt.get());
  const batchText = () => up.done.slice(batchFrom).map(d => text(d.rec)).join("\n");
  root.addEventListener("click", e => {
    const t = e.target, row = t.closest(".u-row");
    if (t.closest("[data-url]")) return urlDialog("");
    if (t.closest("[data-reset]")) { up.resetOptions(); drawOpts(); return toast("已恢复默认选项"); }
    if (t.closest("[data-more]")) { shown += PAGE; return drawHist(); }
    if (t.closest("[data-copyall]")) return copy(batchText(), `已复制 ${up.done.length - batchFrom} 个链接`);
    if (t.closest("[data-clear]")) {
      const old = store.get("uploadHistory", []); store.set("uploadHistory", []); batchFrom = up.done.length; drawHist();
      return toast(`已清空 ${old.length} 条记录`, { sub: "只清这台设备上的记录，文件还在", action: { label: "撤回", fn: () => { store.set("uploadHistory", [...old, ...store.get("uploadHistory", [])]); drawHist(); toast("已恢复记录"); } } });
    }
    if (!row) return;
    if (row.dataset.job) { const j = up.jobs.find(j => j.id === +row.dataset.job); if (!j) return; if (t.closest("[data-cancel]")) up.cancel(j); if (t.closest("[data-retry]")) up.retry(j); return; }
    const all = store.get("uploadHistory", []), r = all[+row.dataset.i];
    if (t.closest("[data-copy]")) copy(text(r));
    if (t.closest("[data-del]")) {
      all.splice(+row.dataset.i, 1); store.set("uploadHistory", all); drawHist();
      toast("已从记录里移除 1 个", { sub: "文件还在", action: { label: "撤回", fn: () => { const a = store.get("uploadHistory", []); a.push(r); a.sort((x, y) => x.time - y.time); store.set("uploadHistory", a); drawHist(); toast("已恢复记录"); } } });
    }
  });
  $("[name=autoCopy]", root).onchange = e => up.setOption({ autoCopy: e.target.checked });

  const off = up.subscribe((type, j) => {
    if (type === "add" || type === "change") { if (type === "add" && up.jobs.length === 1) { batchFrom = up.done.length; drawHist(); } putJob(j); }
    if (type === "done" || type === "remove") { $(`[data-job="${j.id}"]`, jobBox)?.remove(); drawHist(); }
    if (type === "idle") {
      const n = up.done.length - batchFrom, bad = up.jobs.length; if (!n && !bad) return;
      if (bad) toast(n ? `已上传 ${n} 个，另外 ${bad} 个失败` : `${bad} 个文件上传失败`, { sub: "原因写在列表里，可以重试" });
      else if (n && up.options().autoCopy) copy(batchText(), `已上传 ${n} 个，链接已复制`);
      else if (n) toast(`已上传 ${n} 个`, { ms: 5000, action: { label: "复制链接", fn: () => copy(batchText(), `已复制 ${n} 个链接`) } });
    }
  });
  up.jobs.forEach(putJob); drawHist();

  /* ---------- 选文件、拖放、粘贴 ---------- */
  drop.addEventListener("click", e => { if (e.target !== input) input.click(); });
  drop.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  input.onchange = () => { up.add([...input.files].map(file => ({ file }))); input.value = ""; };
  let depth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes("Files");
  const on = {
    dragenter: e => { if (hasFiles(e)) { depth++; drop.classList.add("over"); } },
    dragleave: e => { if (hasFiles(e) && --depth <= 0) { depth = 0; drop.classList.remove("over"); } },
    dragover: e => { if (hasFiles(e)) e.preventDefault(); },
    drop: async e => {
      if (!hasFiles(e)) return; e.preventDefault(); depth = 0; drop.classList.remove("over");
      const list = await up.fromDrop(e.dataTransfer).catch(() => []);
      list.length ? up.add(list) : toast("没有找到可以上传的文件");
    },
    paste: e => {
      if (e.target.closest("input,textarea") || $(".q-overlay")) return;
      const files = [...e.clipboardData.files];
      if (files.length) { e.preventDefault(); return up.add(files.map(f => ({ file: f.name === "image.png" ? new File([f], `截图_${stamp()}.png`, { type: f.type }) : f }))); }
      const t = e.clipboardData.getData("text").trim(); if (/^https?:\/\/\S+/.test(t)) { e.preventDefault(); urlDialog(t); }
    },
  };
  for (const k in on) document.addEventListener(k, on[k]);
  const stamp = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace(/\D/g, "");

  function urlDialog(text) {
    const m = modal({ title: "从链接上传", body: html`<label class="field col"><span>每行一个链接</span><textarea class="in" rows="5" placeholder="https://" autofocus>${text}</textarea></label>
      <div class="radios"><label class="check"><input type="radio" name="how" value="save" checked><span>下载后存进图床<small>原站删了也不影响</small></span></label><label class="check"><input type="radio" name="how" value="ext"><span>只记录外链<small>不占空间，访问时跳到原地址</small></span></label></div>`,
      foot: html`<button type="button" class="q-btn" data-ok>开始</button><button type="button" class="q-btn ghost" data-x>取消</button>` });
    $("[data-ok]", m.el).onclick = e => busy(e.currentTarget, async () => {
      const urls = [...new Set($("textarea", m.el).value.split(/\s+/).filter(u => /^https?:\/\/\S/.test(u)))];
      if (!urls.length) return toast("没有找到以 http 开头的链接");
      const nameOf = u => { try { return decodeURIComponent(new URL(u).pathname.split("/").pop()) || new URL(u).hostname; } catch { return "file"; } };
      if ($("[name=how]:checked", m.el).value === "ext") {
        const mime = n => ({ image: "image/" + (/\.(\w+)$/.exec(n)?.[1] || "jpeg").replace("jpg", "jpeg"), video: "video/mp4", audio: "audio/mpeg" })[kind(n)] || "application/octet-stream";
        up.add(urls.map(u => ({ url: u, file: new File([""], nameOf(u), { type: mime(nameOf(u)) }) })), { channel: "external", channelName: "", naming: "default" });
        return m.close();
      }
      const bad = [];
      for (const u of urls) {
        try {
          const r = await fetch("/api/fetchRes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: u }) });
          if (!r.ok) throw 0;
          const b = await r.blob(), type = (r.headers.get("content-type") || b.type || "").split(";")[0];
          if (/^text\/html/.test(type)) throw 0;
          let name = nameOf(u); const ext = type.split("/")[1]?.replace("jpeg", "jpg").replace(/\+.*/, "");
          if (!/\.\w{2,5}$/.test(name) && ext) name += "." + ext;
          up.add([{ file: new File([b], name, { type }) }]);
        } catch { bad.push(u); }
      }
      if (!bad.length) return m.close();
      $("textarea", m.el).value = bad.join("\n");
      toast(`${bad.length} 个链接下载失败`, { sub: "可能是对方禁止下载，或者链接是网页不是文件" });
    });
  }
  return { destroy() { off(); for (const k in on) document.removeEventListener(k, on[k]); } };
}

function notice(cfg) {
  const t = cfg.announcement; if (!t) return "";
  const key = String(cfg.announcementRefreshAt || t);
  if (store.get("noticeRead") === key) return "";
  // 公告由管理员填写，允许 HTML
  setTimeout(() => { const b = $("[data-notice-ok]"); if (b) b.onclick = () => { store.set("noticeRead", key); const n = b.closest(".notice"); Quiet.slide(n, false, () => {}, () => n.remove()); }; });
  return html`<aside class="notice"><div>${raw(t)}</div><button type="button" class="q-btn ghost sm" data-notice-ok>知道了</button></aside>`;
}

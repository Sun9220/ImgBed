import { html, $, api, ic, emptyState, baseName, encPath, linkOf, kind, copy, format, fmt, metaSize, num, cleanDir, busy, modal } from "./util.js";

const PAGE = 60;
export default function (root, app) {
  let dir = "", files = [], ver = 0;
  root.innerHTML = String(html`<div class="page"><div class="bar"><nav class="crumbs" aria-label="目录"></nav><span class="q-sub" data-count></span></div><div class="folders"></div><div class="files grid loading"></div><div class="more"><button type="button" class="q-btn ghost" data-more hidden>再加载一些</button></div></div>`);
  const box = $(".files", root), url = f => "/file/" + encPath(f.name);
  async function load(more) {
    const my = ++ver;
    try {
      const r = await api("/api/public/list?" + new URLSearchParams({ dir, start: more ? files.length : 0, count: PAGE })); if (my !== ver) return;
      files = more ? [...files, ...r.files] : r.files;
      const parts = dir ? dir.split("/") : [], path = d => "/browse/" + encPath(cleanDir(d));
      $(".crumbs", root).innerHTML = String(html`<a href="/browse">浏览</a>${parts.map((p, i) => html`<i>/</i><a href="${path(parts.slice(0, i + 1).join("/"))}">${p}</a>`)}`);
      $("[data-count]", root).textContent = files.length ? `已显示 ${num(files.length)} 个` : "";
      $(".folders", root).innerHTML = String(html`${r.directories.map(d => html`<div class="folder"><a href="${path(d)}">${ic("folder")}<span>${baseName(cleanDir(d))}</span></a></div>`)}`);
      box.className = "files grid";
      box.innerHTML = String(files.length ? html`${files.map((f, i) => { const k = kind(f.name, f.metadata?.FileType); return html`<div class="tile" data-i="${i}"><button type="button" class="t-open" aria-label="查看 ${baseName(f.name)}"><span class="t-img">${k === "image" ? html`<img src="${url(f)}" alt="" loading="lazy" decoding="async">` : ic(k)}</span></button><div class="t-info"><span class="t-name">${baseName(f.name)}</span><span class="t-sub">${metaSize(f.metadata)}</span></div><button type="button" class="icon-btn t-copy" aria-label="复制链接" title="复制链接">${ic("copy")}</button></div>`; })}` : r.directories.length ? "" : emptyState("image", "这里还没有文件"));
      $("[data-more]", root).hidden = r.returnedCount < PAGE;
    } catch (e) { if (my === ver) { box.className = "files"; $("[data-more]", root).hidden = true; box.innerHTML = String(emptyState("warn", e.status === 403 ? (/disabled/.test(e.message) ? "没有开放浏览" : "这个目录没有开放") : e.message)); } }
  }
  root.addEventListener("click", e => {
    const t = e.target, tl = t.closest(".tile"); if (t.closest("[data-more]")) return busy(t.closest("[data-more]"), () => load(true)); if (!tl) return;
    const f = files[tl.dataset.i], n = baseName(f.name), k = kind(f.name, f.metadata?.FileType), text = () => format(linkOf(app.cfg.urlPrefix, f.name), n, fmt.get());
    if (t.closest(".t-copy")) return copy(text());
    if (k === "file") return window.open(url(f), "_blank", "noopener");
    const m = modal({ title: n, wide: true, cls: "detail", body: html`<div class="d-view solo">${k === "image" ? html`<img src="${url(f)}" alt="${n}">` : k === "video" ? html`<video src="${url(f)}" controls autoplay></video>` : html`<audio src="${url(f)}" controls autoplay></audio>`}</div>`, foot: html`<button type="button" class="q-btn" data-copy>复制链接</button><a class="q-btn ghost" href="${url(f)}" target="_blank" rel="noopener">打开原文件</a>` });
    $("[data-copy]", m.el).onclick = () => copy(text());
  });
  const update = () => { dir = cleanDir(decodeURIComponent(location.pathname.replace(/^\/browse\/?/, ""))); return load(); };
  update();
  return { update, destroy() { ver++; } };
}

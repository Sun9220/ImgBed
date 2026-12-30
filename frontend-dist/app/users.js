import { html, $, api, ic, toast, emptyState, num, when, metaSize, busy } from "./util.js";
import { srcOf, thumbOf } from "./files.js";

const PAGE = 50, INNER = 24;
export default function (root) {
  let list = [], blockedIps = new Set(), end = false, onlyBlocked = false;
  root.innerHTML = String(html`<div class="page mid"><div class="bar"><h1>上传者</h1><span class="q-sub" data-count></span><span class="grow"></span>
    <div class="q-seg sm" data-tab role="group" aria-label="范围"><button type="button" data-v="" aria-current="true">全部</button><button type="button" data-v="1" aria-current="false">已封禁</button></div></div>
    <div class="u-list loading"></div><div class="more"><button type="button" class="q-btn ghost" data-more hidden>再加载 ${PAGE} 个</button></div></div>`);
  const box = $(".u-list", root);
  const row = u => { const b = blockedIps.has(u.ip); return html`<div class="q-row" data-ip="${u.ip}"><div class="q-line"><b class="ip">${u.ip}</b><span class="q-sub">${u.address && u.address !== "未知" ? u.address : ""}</span>${b ? html`<em class="tagx bad">已封禁</em>` : ""}<span class="q-sub num-r">${u.count == null ? "" : num(u.count) + " 个文件"}</span>
    <span class="q-acts"><button type="button" class="q-btn ghost sm" data-ban>${b ? "解除封禁" : "封禁"}</button></span><button type="button" class="q-chev" aria-expanded="false" aria-label="展开 ${u.ip} 的文件">${ic("chevron")}</button></div><div class="q-body"></div></div>`; };
  function draw() {
    box.className = "u-list";
    const seen = new Set(list.map(u => u.ip)), show = onlyBlocked ? [...list.filter(u => blockedIps.has(u.ip)), ...[...blockedIps].filter(i => !seen.has(i)).map(ip => ({ ip }))] : list;
    box.innerHTML = String(show.length ? html`${show.map(row)}` : emptyState("user", onlyBlocked ? "没有封禁任何 IP" : "还没有上传记录"));
    $("[data-count]", root).textContent = onlyBlocked ? `${show.length} 个 IP 不能上传` : `${num(list.length)}${end ? "" : "+"} 个 IP`;
    $("[data-more]", root).hidden = end || onlyBlocked;
  }
  async function load() {
    try {
      const [l, b] = await Promise.all([api(`/api/manage/cusConfig/list?start=${list.length}&count=${PAGE}`), api("/api/manage/cusConfig/blockipList", { text: true })]);
      list.push(...l); end = l.length < PAGE; blockedIps = new Set(b.split(",").map(s => s.trim()).filter(Boolean)); draw();
    } catch (e) { box.className = "u-list"; if (!list.length) box.innerHTML = String(emptyState("warn", "没有加载出来：" + e.message)); else toast(e.message, { kind: "err" }); }
  }
  async function ban(ip, on, undo) {
    try {
      await api("/api/manage/cusConfig/" + (on ? "blockip" : "whiteip"), { method: "POST", body: ip, text: true });
      on ? blockedIps.add(ip) : blockedIps.delete(ip); draw();
      toast(on ? `已封禁 ${ip}` : `已解除封禁 ${ip}`, undo ? {} : { sub: on ? "这个 IP 不能再上传，已有的文件不受影响" : "", action: { label: "撤回", fn: () => ban(ip, !on, true) } });
    } catch (e) { toast(e.message, { kind: "err" }); }
  }
  async function files(r) {
    const body = $(".q-body", r), ip = r.dataset.ip, have = body.querySelectorAll("a").length;
    try {
      const d = await api(`/api/manage/cusConfig/files?ip=${encodeURIComponent(ip)}&start=${have}&count=${INNER}`);
      const fs = d.data.map(f => ({ name: f.id || f.name, metadata: f.metadata }));
      if (!have) body.innerHTML = '<div class="mini"></div>';
      $(".mini", body).insertAdjacentHTML("beforeend", String(html`${fs.map(f => html`<a href="${srcOf(f)}" target="_blank" rel="noopener" title="${f.name}"><span class="t-img">${thumbOf(f)}</span><span class="t-name">${f.metadata?.FileName || f.name}</span><span class="t-sub">${metaSize(f.metadata)} · ${when(f.metadata?.TimeStamp)}</span></a>`)}`));
      $("[data-inner]", body)?.remove();
      if (!d.total) body.innerHTML = '<p class="q-sub">没有文件</p>';
      else if (have + fs.length < d.total) body.insertAdjacentHTML("beforeend", String(html`<button type="button" class="q-btn ghost sm" data-inner>再显示一些（共 ${num(d.total)} 个）</button>`));
    } catch (e) { body.innerHTML = String(html`<p class="q-sub">没有加载出来：${e.message}</p>`); }
  }
  // 展开时才去取文件；先占好高度，免得动画跳
  root.addEventListener("click", e => {
    const t = e.target, r = t.closest(".q-row");
    if (t.closest("[data-more]")) return busy(t.closest("[data-more]"), load);
    const tab = t.closest("[data-tab] button"); if (tab) { onlyBlocked = !!tab.dataset.v; return draw(); }
    if (!r) return;
    if (t.closest("[data-ban]")) return ban(r.dataset.ip, !blockedIps.has(r.dataset.ip));
    if (t.closest("[data-inner]")) return busy(t.closest("[data-inner]"), () => files(r));
    if (t.closest(".q-line") && !r.dataset.got && (t.closest(".q-chev") || !t.closest("button"))) { r.dataset.got = "1"; $(".q-body", r).innerHTML = '<div class="mini loading"></div>'; $(".mini", r); files(r).then(() => $(".mini", r)?.classList.remove("loading")); }
  });
  load();
}

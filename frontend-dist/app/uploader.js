// 上传引擎：排队、压缩、分块、重试。离开上传页也继续跑
import { store, explain, linkOf, kind, cleanDir } from "./util.js";
import { app } from "./main.js";

const MB = 1048576, PARALLEL = 3;
export const CHANNELS = { telegram: "Telegram", cfr2: "Cloudflare R2", s3: "S3", discord: "Discord", huggingface: "HuggingFace", webdav: "WebDAV" };
export const jobs = [];            // 进行中和失败的
export const done = [];            // 这次打开页面后传完的
const subs = new Set();
export const subscribe = fn => (subs.add(fn), () => subs.delete(fn));
const emit = (type, job) => subs.forEach(f => f(type, job));

/* ---------- 选项：自己改过的优先，其余用管理员设的默认值 ---------- */
export function options() {
  const c = app.cfg, bar = Number(c.defaultCompressBar) || 5;
  return {
    channel: c.defaultUploadChannel || "telegram", channelName: String(c.defaultChannelName || ""), folder: cleanDir(c.defaultUploadFolder),
    naming: c.defaultUploadNameType || "default", compress: c.defaultCustomerCompress !== false, bar,
    target: Math.min(Number(c.defaultCompressQuality) || 4, bar), webp: c.defaultConvertToWebp === true, retry: true, tgCompress: true, autoCopy: false,
    ...store.get("uploadOptions", {}),
  };
}
export const setOption = patch => store.set("uploadOptions", { ...store.get("uploadOptions", {}), ...patch });
export const resetOptions = () => store.set("uploadOptions", { autoCopy: options().autoCopy });

/* ---------- 图片处理 ---------- */
async function isAnimated(f) {
  const t = new TextDecoder("latin1").decode(await f.slice(0, 65536).arrayBuffer());
  return f.type === "image/webp" ? t.includes("ANIM") : f.type === "image/png" && t.includes("acTL");
}
const toBlob = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
async function shrink(file, o) {
  const over = o.compress && file.size > o.bar * MB, convert = o.webp && file.type !== "image/webp";
  if (!/^image\/(jpeg|png|webp|bmp)$/.test(file.type) || (!over && !convert) || await isAnimated(file)) return file;
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const type = convert || file.type !== "image/jpeg" ? "image/webp" : "image/jpeg", limit = over ? o.target * MB : Infinity;
  const c = document.createElement("canvas"); let scale = 1, q = .92, out = null;
  for (let i = 0; i < 9; i++) {
    c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    out = await toBlob(c, type, q);
    if (!out || out.type !== type) { out = null; break; }     // 浏览器不支持这种格式
    if (out.size <= limit) break;
    if (q > .75) q -= .09; else scale *= Math.max(.6, Math.sqrt(limit / out.size) * .97);
  }
  bmp.close();
  if (!out || (!convert && out.size >= file.size)) return file;
  const ext = type === "image/webp" ? "webp" : "jpg";
  return new File([out], /\.jpe?g$/i.test(file.name) && ext === "jpg" ? file.name : file.name.replace(/\.[^.]*$/, "") + "." + ext, { type });
}

/* ---------- 请求 ---------- */
class Stop extends Error {}
function send(job, params, fd, onProgress) {
  return new Promise((ok, no) => {
    const o = job.opt, x = new XMLHttpRequest();
    const q = new URLSearchParams({ serverCompress: String(o.tgCompress), uploadChannel: o.channel, uploadNameType: o.naming, autoRetry: String(o.retry), uploadFolder: job.folder, ...params });
    if (o.channelName) q.set("channelName", o.channelName);
    x.open("POST", "/upload?" + q);
    if (onProgress) x.upload.onprogress = e => e.lengthComputable && onProgress(e.loaded);
    const off = () => job.xhrs.delete(x);
    x.onload = () => {
      off();
      if (x.status === 401) return no(new Error("登录已过期，请刷新页面重新登录"));
      if (x.status >= 400) return no(Object.assign(new Error(explain(x.status, x.responseText)), { status: x.status }));
      try { ok(JSON.parse(x.responseText)); } catch { no(new Error("服务器返回的内容看不懂")); }
    };
    x.onerror = () => { off(); no(new Error("网络中断")); };
    x.onabort = () => { off(); no(new Stop()); };
    job.xhrs.add(x); x.send(fd);
  });
}
const form = o => { const f = new FormData(); for (const k in o) Array.isArray(o[k]) ? f.append(k, ...o[k]) : f.append(k, o[k]); return f; };
const progress = (job, sent) => { const p = Math.min(99, Math.round(sent / job.file.size * 100)); if (p !== job.pct) { job.pct = p; emit("change", job); } };
async function sha256(file) {
  const h = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function single(job) {
  const f = { file: [job.file, job.file.name] };
  if (job.opt.channel === "external") f.url = job.url;
  if (job.opt.channel === "huggingface") f.sha256 = await sha256(job.file);
  return send(job, {}, form(f), n => progress(job, n));
}
async function chunked(job) {
  const file = job.file, step = (job.opt.channel === "discord" ? 9 : 16) * MB, total = Math.ceil(file.size / step);
  const base = { originalFileName: file.name, originalFileType: file.type || "application/octet-stream", totalChunks: String(total) };
  const init = await send(job, { initChunked: "true" }, form(base)), id = init.uploadId;
  try {
    const sent = new Array(total).fill(0); let next = 0, failed = null;
    const one = async i => {
      const part = file.slice(i * step, Math.min(file.size, (i + 1) * step));
      for (let t = 1; ; t++) {
        try {
          return await send(job, { chunked: "true" }, form({ ...base, file: [part, `${file.name}.part${String(i).padStart(3, "0")}`], chunkIndex: String(i), uploadId: id }),
            n => { sent[i] = Math.min(n, part.size); progress(job, sent.reduce((a, b) => a + b, 0)); });
        } catch (e) { if (e instanceof Stop || job.stopped || failed || t >= 3) throw e; await new Promise(r => setTimeout(r, 2000 * t)); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, total) }, async () => {
      while (next < total && !failed) { const i = next++; try { await one(i); } catch (e) { failed ??= e; } }
    }));
    if (job.stopped) throw new Stop();
    if (failed) throw failed;
    job.state = "merge"; emit("change", job);
    return await send(job, { chunked: "true", merge: "true" }, form({ ...base, uploadId: id }));
  } catch (e) { fetch(`/upload?cleanup=true&uploadId=${id}&totalChunks=${total}`).catch(() => {}); throw e; }
}
async function hfDirect(job) {   // 大文件直接传到 HuggingFace，不经过 Worker
  const file = job.file, ctl = job.ctl, J = { "Content-Type": "application/json" };
  const call = async (u, b) => { const r = await fetch(u, { method: "POST", headers: J, body: JSON.stringify(b), signal: ctl.signal }), t = await r.text(); if (!r.ok) throw new Error(explain(r.status, t)); const j = JSON.parse(t); if (!j.success) throw new Error(j.error || "HuggingFace 没有接受这个文件"); return j; };
  const hash = await sha256(file), head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  const common = { fileSize: file.size, fileName: file.name, fileType: file.type, sha256: hash };
  const info = await call("/upload/huggingface/getUploadUrl", { ...common, fileSample: btoa(String.fromCharCode(...head)), channelName: job.opt.channelName, uploadNameType: job.opt.naming, uploadFolder: job.folder });
  if (!info.alreadyExists && info.needsLfs && info.uploadAction) {
    const { href, header = {} } = info.uploadAction, step = parseInt(header.chunk_size);
    if (step) {
      const parts = [];
      for (const k of Object.keys(header).filter(k => /^\d+$/.test(k)).sort((a, b) => a - b)) {
        const r = await fetch(header[k], { method: "PUT", body: file.slice((k - 1) * step, Math.min(file.size, k * step)), signal: ctl.signal });
        if (!r.ok || !r.headers.get("ETag")) throw new Error(`第 ${k} 块没有传上去（${r.status}）`);
        parts.push({ partNumber: Number(k), etag: r.headers.get("ETag") }); progress(job, Math.min(file.size, k * step));
      }
      const lfs = "application/vnd.git-lfs+json", r = await fetch(href, { method: "POST", headers: { Accept: lfs, "Content-Type": lfs }, body: JSON.stringify({ oid: info.oid, parts }), signal: ctl.signal });
      if (!r.ok) throw new Error(`HuggingFace 合并出错（${r.status}）`);
    } else {
      const r = await fetch(href, { method: "PUT", headers: header, body: file, signal: ctl.signal });
      if (!r.ok) throw new Error(`HuggingFace 上传出错（${r.status}）`);
    }
  }
  const { fileSample, ...rest } = common;
  return [{ src: (await call("/upload/huggingface/commitUpload", { ...rest, fullId: info.fullId, filePath: info.filePath, channelName: info.channelName })).src }];
}

/* ---------- 队列 ---------- */
let running = 0, seq = 0;
async function run(job) {
  running++; job.state = "prep"; emit("change", job);
  try {
    if (job.opt.channel !== "external" && !job.ready) {
      try { job.file = await shrink(job.file, job.opt); } catch { /* 处理不了就传原图 */ }
      job.ready = true;
    }
    if (job.stopped) throw new Stop();
    job.state = "up"; job.pct = 0; emit("change", job);
    const ch = job.opt.channel, n = job.file.size;
    if (ch === "webdav" && n > 100 * MB) throw new Error("WebDAV 单个文件最大 100 MB，请换一个渠道");
    const res = ch === "huggingface" && n >= 20 * MB ? await hfDirect(job)
      : ch !== "webdav" && ch !== "external" && n > (ch === "discord" ? 9 : 20) * MB ? await chunked(job) : await single(job);
    const src = res?.[0]?.src; if (!src) throw new Error("服务器没有返回链接");
    const id = src.replace(/^.*?\/file\//, "");
    const rec = { name: job.file.name, url: linkOf(app.cfg.urlPrefix, id), time: Date.now(), type: (job.file.name.split(".").pop() || "").toLowerCase() };
    store.set("uploadHistory", [...store.get("uploadHistory", []), rec].slice(-1000));
    done.push(Object.assign(job, { rec })); jobs.splice(jobs.indexOf(job), 1); emit("done", job);
  } catch (e) {
    if (!(e instanceof Stop) && e.name !== "AbortError" && !job.stopped) { job.state = "err"; job.err = e.message; emit("change", job); }
  } finally { running--; pump(); }
}
function pump() {
  while (running < PARALLEL) { const j = jobs.find(j => j.state === "wait"); if (!j) break; run(j); }
  if (!running && !jobs.some(j => j.state === "wait")) emit("idle");
}
/** items: [{file, dir}]；dir 是拖进来的文件夹里的相对目录 */
export function add(items, over = {}) {
  const opt = { ...options(), ...over };
  for (const { file, dir, url } of items) {
    const job = { id: ++seq, file, url, name: file.name, folder: [opt.folder, cleanDir(dir)].filter(Boolean).join("/"), opt, state: "wait", pct: 0, xhrs: new Set(), ctl: new AbortController(), thumb: kind(file.name, file.type) === "image" && file.size ? URL.createObjectURL(file) : "" };
    jobs.push(job); emit("add", job);
  }
  pump();
}
export function retry(job) { job.opt = { ...options(), ...(job.opt.channel === "external" ? { channel: "external" } : {}) }; job.state = "wait"; job.err = ""; emit("change", job); pump(); }
export function cancel(job) {
  job.stopped = true; job.xhrs.forEach(x => x.abort()); job.ctl.abort();
  const i = jobs.indexOf(job); if (i >= 0) jobs.splice(i, 1);
  if (job.thumb) URL.revokeObjectURL(job.thumb);
  emit("remove", job); pump();
}
addEventListener("beforeunload", e => { if (jobs.some(j => j.state !== "err")) e.preventDefault(); });

/** 从拖放里取文件，文件夹会一层层展开 */
export async function fromDrop(dt) {
  const entries = [...dt.items].filter(i => i.kind === "file").map(i => i.webkitGetAsEntry?.() || i.getAsFile()), out = [];
  const walk = async (en, dir) => {
    if (!en) return;
    if (en instanceof File) return void out.push({ file: en, dir: "" });
    if (en.isFile) return void out.push({ file: await new Promise((r, j) => en.file(r, j)), dir });
    const rd = en.createReader(); let part;
    do { part = await new Promise((r, j) => rd.readEntries(r, j)); for (const e of part) await walk(e, dir ? dir + "/" + en.name : en.name); } while (part.length);
  };
  for (const en of entries) await walk(en, "");
  return out;
}

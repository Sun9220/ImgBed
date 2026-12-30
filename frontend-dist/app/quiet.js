/* quiet-ui:原生 JS,零依赖,配套 quiet.css。放在 <body> 末尾引入,之后用全局 Quiet
   Quiet.toast("已复制 6 个")                              图标按文字判断;也可以 {kind:"warn"} 指定
   Quiet.toast("已删除 3 个",{action:{label:"撤回",fn}, sub:"之后也能在回收站找回"})
   await Quiet.confirm({title,message,okText,danger,typeToConfirm})  → true / false
   Quiet.foldBox(el,opening,set)   整个框的高度平滑变化,set() 里切换状态
   Quiet.slide(el,opening,set,end) 单独一块从 0 展开 / 收到 0,真正隐藏放在 end 里
   Quiet.toc(nav,scroller)         目录:nav 里 button[data-to="板块 id"],点了滚过去,滚动时高亮
   Quiet.empty("search","没有符合的结果")  空状态 HTML
   自动生效:<details class="q-details">、.q-fold / .q-row 整行开合、.q-seg / .q-toc 底色滑动 */
const Quiet=(()=>{
  const EASE="cubic-bezier(.25,.7,.3,1)";
  const still=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  /* ---------- 图标 ---------- */
  const ICONS={
    ok:'<path d="M5 12.5l4.5 4.5L19 7.5"/>', err:'<path d="M7 7l10 10M17 7L7 17"/>',
    warn:'<path d="M12 6v7M12 17.5h.01"/>', info:'<path d="M12 11v6.5M12 6.5h.01"/>',
    busy:'<path d="M20 12a8 8 0 1 1-5.5-7.6"/>',
    undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
    copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>',
    save:'<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>', send:'<path d="M12 16V5M7 9.5l5-5 5 5M5 20h14"/>',
    cloud:'<path d="M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.2a4 4 0 0 1-.5 7.8z"/>',
    search:'<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    box:'<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
    refresh:'<path d="M19 12a7 7 0 1 1-2.2-5.1L19 9"/><path d="M19 4.5V9h-4.5"/>',
    link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    folder:'<path d="M4 18V6h5l2 2.5h9V18z"/>', file:'<path d="M7 4h7l4 4v12H7z"/><path d="M14 4v4h4"/>',
    image:'<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M5 17l4.5-5 3.5 3.5 2.5-2.5L19 16"/><path d="M15.5 9h.01"/>',
    video:'<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M10.5 9.5l4 2.5-4 2.5z"/>',
    audio:'<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    tag:'<path d="M4 4h7l9 9-7 7-9-9z"/><path d="M8.5 8.5h.01"/>', move:'<path d="M4 18V6h5l2 2.5h9V18z"/><path d="M9.5 13.5h5M12.5 11.5l2 2-2 2"/>',
    shield:'<path d="M12 4l7 2.5V12c0 4-3 6.7-7 8-4-1.3-7-4-7-8V6.5z"/>', ban:'<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>',
    plus:'<path d="M12 5v14M5 12h14"/>', edit:'<path d="M5 19l1-4L16 5l3 3L9 18z"/>', open:'<path d="M13 5h6v6M19 5l-8 8"/><path d="M10 6H5v13h13v-5"/>',
    moon:'<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>', sun:'<circle cx="12" cy="12" r="3.5"/><path d="M12 4v1M12 19v1M4 12h1M19 12h1M6.5 6.5l.5.5M17 17l.5.5M17.5 6.5l-.5.5M7 17l-.5.5"/>',
    exit:'<path d="M10 5H5v14h5M10 12h10M16.5 8.5L20 12l-3.5 3.5"/>', filter:'<path d="M4 7h16M7 12h10M10 17h4"/>',
    grid:'<rect x="5" y="5" width="5.5" height="5.5" rx="1"/><rect x="13.5" y="5" width="5.5" height="5.5" rx="1"/><rect x="5" y="13.5" width="5.5" height="5.5" rx="1"/><rect x="13.5" y="13.5" width="5.5" height="5.5" rx="1"/>',
    list:'<path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01"/>', user:'<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.6-3.6 3.4-5.5 7-5.5s6.4 1.9 7 5.5"/>',
    left:'<path d="M15 6l-6 6 6 6"/>', right:'<path d="M9 6l6 6-6 6"/>',
    chevron:'<path d="M6 9l6 6 6-6"/>',
  };
  const icon=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]||ICONS.info}</svg>`;
  const dot=(k,tone)=>`<span class="q-dot" data-tone="${tone}" aria-hidden="true">${icon(k)}</span>`;
  const TONE={ok:"ok",err:"err",warn:"warn",info:"info",busy:"info",undo:"ok",trash:"mute",copy:"ok",save:"ok",send:"ok",cloud:"ok",search:"info"};

  /* 按文字判断类型。换项目时按自己的文案增减,并列出全部提示跑一遍核对 */
  function kindOf(m){
    const done=/^已(?!经)/.test(m);
    if(/失败(?! 0)|出错|不正确|没有响应/.test(m)) return done?"warn":"err"; // 主要的事成了、后面一步失败 = 提醒
    if(/(^|[ ·,,])正在/.test(m)) return "busy";
    if(!done&&/^(请|先|没)|没有|无法|无需|不能|不用|待确认|还没/.test(m)) return "warn";
    if(/^已(撤回|恢复|还原|改回)/.test(m)) return "undo";
    if(/^已(删除|清空|移除)/.test(m)) return "trash";
    if(/^已复制/.test(m)) return "copy";
    if(/^已(导出|下载)/.test(m)) return "save";
    if(/^已(推送|发送|提交|发布)/.test(m)) return "send";
    if(/同步|云端/.test(m)) return "cloud";
    if(/^已取消/.test(m)) return "info";
    return done?"ok":"info";
  }

  /* ---------- 提示气泡 ---------- */
  let box,timer;
  function hide(){ clearTimeout(timer); if(box) box.classList.remove("show"); }
  function toast(msg,o={}){
    msg=String(msg);
    if(!box){ box=document.createElement("div"); box.className="q-toast"; box.setAttribute("role","status"); box.setAttribute("aria-live","polite"); document.body.append(box); }
    const kind=o.kind||kindOf(msg), acts=[].concat(o.action||[]);
    box.dataset.kind=kind;
    box.innerHTML=`${dot(kind,TONE[kind]||"info")}<span class="q-toast-msg">${esc(msg)}${o.sub?`<span class="q-toast-sub">${esc(o.sub)}</span>`:""}</span>`;
    if(acts.length){
      const w=document.createElement("span"); w.className="q-toast-acts";
      acts.forEach(a=>{ const b=document.createElement("button"); b.type="button"; b.className="q-btn sm"+(a.ghost?" ghost":""); b.textContent=a.label; b.onclick=e=>{ e.stopPropagation(); hide(); a.fn(); }; w.append(b); });
      box.append(w);
    }
    box.onclick=hide; box.classList.add("show"); clearTimeout(timer);
    const ms=o.ms||(acts.length?12000:Math.min(7000,Math.max(kind==="err"?4500:kind==="warn"?3200:2600,1200+msg.length*90))), end=Date.now()+ms;
    timer=setTimeout(hide,ms);
    box.onmouseenter=()=>clearTimeout(timer); // 停在上面不消失,移开后至少再留 1.5 秒
    box.onmouseleave=()=>{ clearTimeout(timer); if(box.classList.contains("show")) timer=setTimeout(hide,Math.max(1500,end-Date.now())); };
  }

  /* ---------- 展开 / 收起 ----------
     收起时状态立刻切换,内容靠 .closing 类留到动画结束(CSS 里要写 :not(.closing) 才隐藏)。中途反点从当前高度接着走 */
  const dur=d=>Math.round(Math.min(380,200+Math.abs(d)*.25));
  function run(el,frames,ms,opening,end){
    if(!opening) el.classList.add("closing");
    const old=el.style.overflow; el.style.overflow="hidden";
    const a=el._fold=el.animate(frames,{duration:ms,easing:EASE});
    const clean=()=>{ el.style.overflow=old; if(el._fold===a){ el._fold=null; el.classList.remove("closing"); } };
    a.onfinish=()=>{ clean(); if(!opening&&end) end(); };
    el._foldStop=()=>{ a.onfinish=null; a.cancel(); clean(); };
  }
  const high=el=>el.getBoundingClientRect().height;
  function foldBox(el,opening,set,end){
    const from=high(el); if(el._fold) el._foldStop();
    set(); const to=high(el);
    if(still()||!from||!to||Math.abs(to-from)<1){ if(!opening&&end) end(); return; }
    run(el,[{height:from+"px"},{height:to+"px"}],dur(to-from),opening,end);
  }
  function slide(el,opening,set,end){
    const P=["height","paddingTop","paddingBottom","marginTop","marginBottom","borderTopWidth","borderBottomWidth","opacity"];
    const now=()=>{ const c=getComputedStyle(el); return Object.fromEntries(P.map(k=>[k,c[k]])); };
    const zero=Object.fromEntries(P.map(k=>[k,k==="opacity"?"0":"0px"]));
    const on=!!el._fold, cur=opening&&!on?zero:now();
    if(on) el._foldStop();
    set();
    const to=opening?now():zero;
    if(still()||cur.height==="auto"||to.height==="auto"){ if(!opening&&end) end(); return; }
    run(el,[{...cur,minHeight:"0px"},{...to,minHeight:"0px"}],dur(parseFloat(opening?to.height:cur.height)),opening,end);
  }
  document.addEventListener("click",e=>{
    if(!e.target.closest) return;
    const sm=e.target.closest(".q-details>summary");
    if(sm){ // 键盘回车 / 空格也走这里
      e.preventDefault();
      const d=sm.parentElement;
      if(!d.open||d.classList.contains("closing")) return foldBox(d,true,()=>{ d.open=true; });
      const h=high(d); d.open=false; const to=high(d); d.open=true;
      if(d._fold) d._foldStop();
      if(still()){ d.open=false; return; }
      return run(d,[{height:h+"px"},{height:to+"px"}],dur(h-to),false,()=>{ d.open=false; });
    }
    const head=e.target.closest(".q-fold>.q-head,.q-row>.q-line"); if(!head) return;
    // 行里别的控件、正在拖选文字,都不算点这一行
    if(!e.target.closest(".q-chev")&&(e.target.closest("button,input,select,textarea,a,label")||String(getSelection()).trim())) return;
    const el=head.parentElement, open=!el.classList.contains("open");
    foldBox(el,open,()=>el.classList.toggle("open",open));
    const c=head.querySelector(".q-chev"); if(c) c.setAttribute("aria-expanded",String(open));
  });

  /* ---------- 选中底色滑动:.q-seg / .q-toc 里 aria-current 换到别的按钮时自动滑 ---------- */
  new MutationObserver(ms=>{
    const from=new Map(), to=new Map();
    for(const {target:t,oldValue} of ms){ const g=t.parentElement; if(!g||!g.matches(".q-seg,.q-toc")) continue;
      const now=t.getAttribute("aria-current")==="true"; if((oldValue==="true")===now) continue; (now?to:from).set(g,t); }
    for(const [g,b] of to){ const a=from.get(g); if(!a||still()) continue;
      const r=b.getBoundingClientRect(), o=a.getBoundingClientRect(), css=x=>({left:x.left-r.left+"px",top:x.top-r.top+"px",width:x.width+"px",height:x.height+"px"});
      if(r.width&&o.width) b.animate([css(o),css(r)],{pseudoElement:"::before",duration:280,easing:EASE}); }
  }).observe(document.documentElement,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:["aria-current"]});
  const mark=(nav,btn)=>[...nav.children].forEach(b=>{ const v=String(b===btn); if(b.getAttribute("aria-current")!==v) b.setAttribute("aria-current",v); });
  document.addEventListener("click",e=>{ const b=e.target.closest&&e.target.closest(".q-seg>button"); if(b) mark(b.parentElement,b); });

  /* ---------- 目录 + 滚动高亮 ---------- */
  function toc(nav,sc){
    const btns=[...nav.querySelectorAll("button[data-to]")]; let locked=false; // 点过目录先锁定高亮,自己再滚动才重新算(最后一块常常滚不到顶)
    const top=b=>Math.max(0,document.getElementById(b.dataset.to).getBoundingClientRect().top-sc.getBoundingClientRect().top+sc.scrollTop-4);
    sc.addEventListener("scroll",()=>{ if(locked) return;
      if(sc.scrollTop>0&&sc.scrollTop+sc.clientHeight>=sc.scrollHeight-2) return mark(nav,btns[btns.length-1]);
      let cur=btns[0]; for(const b of btns) if(top(b)<=sc.scrollTop+sc.clientHeight*.3) cur=b; mark(nav,cur); },{passive:true});
    ["wheel","touchmove","pointerdown","keydown"].forEach(t=>sc.addEventListener(t,()=>{ locked=false; },{passive:true}));
    btns.forEach(b=>b.addEventListener("click",()=>{ locked=true; mark(nav,b); sc.scrollTo({top:top(b),behavior:still()?"auto":"smooth"}); }));
  }

  /* ---------- 确认弹窗:message 是 HTML,里面的用户数据先用 Quiet.esc 处理 ---------- */
  function confirm(o){
    return new Promise(res=>{
      const ov=document.createElement("div"), back=document.activeElement, k=o.icon||(o.danger?"trash":"info");
      ov.className="q-overlay show";
      ov.innerHTML=`<div class="q-modal" role="alertdialog" aria-modal="true" aria-label="${esc(o.title)}"><h3>${dot(k,o.danger?"err":"info")}${esc(o.title)}</h3><div>${o.message||""}</div>
        ${o.typeToConfirm?`<label class="q-sub" style="display:block;margin-top:14px">请输入「${esc(o.typeToConfirm)}」确认<br><input type="text" autocomplete="off" style="margin-top:6px;padding:8px 10px;font:inherit"></label>`:""}
        <div class="q-foot"><button type="button" class="q-btn${o.danger?" danger":""}" data-ok>${esc(o.okText||"确定")}</button><button type="button" class="q-btn ghost" data-no>取消</button></div></div>`;
      document.body.append(ov);
      const ok=ov.querySelector("[data-ok]"), no=ov.querySelector("[data-no]"), inp=ov.querySelector("input");
      const done=v=>{ document.removeEventListener("keydown",key,true); ov.remove(); if(back&&back.isConnected) back.focus({preventScroll:true}); res(v); };
      const key=e=>{
        if(e.key==="Escape"){ e.preventDefault(); e.stopPropagation(); done(false); }
        else if(e.key==="Tab"){ const f=[...ov.querySelectorAll("button:not(:disabled),input,a[href]")], i=f.indexOf(document.activeElement); e.preventDefault(); f[(i+(e.shiftKey?-1:1)+f.length)%f.length].focus(); }
      };
      document.addEventListener("keydown",key,true);
      if(inp){ ok.disabled=true; inp.oninput=()=>{ ok.disabled=inp.value.trim()!==o.typeToConfirm; }; }
      ok.onclick=()=>done(true); no.onclick=()=>done(false); ov.onclick=e=>{ if(e.target===ov) done(false); };
      (inp||(o.danger?no:ok)).focus(); // 危险操作默认停在「取消」
    });
  }
  const empty=(k,text)=>`<div class="q-empty">${dot(k,"mute")}${esc(text)}</div>`;
  return {toast,hide,confirm,foldBox,slide,toc,empty,icon,dot,kindOf,esc};
})();

window.Quiet=Quiet;

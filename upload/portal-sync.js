// OPPO CARE+ CRM v1.4: runs INSIDE the promoter's own logged-in pos.acko.com page in the app (never on a server).
// Promoter view (Rik, 28 Dec): home page "Transactions" list = model, "27 Dec, 10:39 PM", customer mobile, COMPLETED.
// 29 Dec: the portal's own list already holds plan, amount and IMEI for every row, so they are read from there in one go
// (readList). Opening each sale one by one took ~2 s per sale and never finished for busy stores; it is now only the fallback.
// Returns only: date, time, model, plan, amount, and a one-way code (SHA-256) of the IMEI for duplicates.
// No customer name or mobile number, and no raw IMEI or policy number, leaves this page.
// The app fetches this file fresh on each sync, so fixes need no new APK. Result: window.__crm (JSON string).
// {go: url} asks the app to open that portal page and run this again (once).
(async () => {
  const out = o => { window.__crm = JSON.stringify(o); };
  try {
    const T0 = Date.now();   // the app waits about 2 minutes per run: stop at 100 s and ask for another run (more: 1)
    const sl = ms => new Promise(r => setTimeout(r, ms));
    const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
    const isLogin = () => /login|signin|\/auth/i.test(location.href) || !!document.querySelector('input[type="password"], input[autocomplete="one-time-code"], input[type="tel"]:not([readonly])') && !/transactions/i.test(document.body.innerText);
    const txt = el => (el && el.innerText || "").trim();
    const MON = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
    const pad = n => String(n).padStart(2, "0");
    const now = new Date();
    const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    const today = ymd(now), yday = ymd(new Date(now - 864e5));
    const DT = /(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*,?\s+(\d{1,2}):(\d{2})\s*([AP]M)/i;
    const toDate = m => { let y = now.getFullYear(); const mo = MON[m[2].toLowerCase()]; if (mo > now.getMonth() + 1 + 1) y--; return `${y}-${pad(mo)}-${pad(m[1])}`; };

    const mstart = today.slice(0, 8) + "01", from = yday < mstart ? yday : mstart;

    // 0) the list component's own data. Only model, plan, amount, IMEI (hashed at once), status and time are touched; the customer is not.
    const listProps = () => {
      // the portal is a Preact page: walk its component tree from the root to the transactions list
      const root = document.getElementById("__next"), todo = root && root.__k ? [root.__k] : [];
      for (let i = 0; todo.length && i < 20000; i++) {
        const v = todo.pop(); if (!v) continue;
        if (Array.isArray(v)) { todo.push(...v); continue; }
        const p = v.props; if (p && typeof p === "object" && Array.isArray(p.orders) && "hasMore" in p) return p;
        if (v.__k) todo.push(v.__k);
      }
      return null;
    };
    const when = o => new Date(o.status === "POLICY_CREATED" && o.policy_issued_on ? o.policy_issued_on : o.updated_on);
    const usable = p => p && p.orders.every(o => o && o.status && !isNaN(when(o))) && p.orders.filter(o => o.status === "POLICY_CREATED").every(o => o.device && o.plan && o.plan.plan_name);
    const readList = async () => {
      let p = listProps(), still = 0;
      const old = () => p.orders.length && ymd(when(p.orders[p.orders.length - 1])) < stopAt;
      // rows already read on this phone (no customer details, IMEI only as a code). After one full read of the month, later syncs only go back 3 days.
      let mem = {}; try { mem = JSON.parse(localStorage.getItem("crmList") || "{}") } catch (e) {}
      if (mem.m !== today.slice(0, 7) || !mem.rows) mem = {m: today.slice(0, 7), full: "", rows: {}};
      const back = mem.full ? ymd(new Date(new Date(mem.full + "T12:00:00") - 3 * 864e5)) : from, stopAt = back > from ? back : from;
      let cut = 0;
      // the portal keeps "hasMore" on when the number of sales is an exact multiple of 10: an answered call that adds no row means the end
      const calls = () => performance.getEntriesByType("resource").filter(e => /dealer-dashboard/.test(e.name) && e.responseStatus === 200).length;
      while (p.hasMore && !old()) {
        if (Date.now() - T0 > 100000) { cut = 1; break; }
        const n = p.orders.length, c0 = calls(); let end = 0;
        window.scrollTo(0, document.documentElement.scrollHeight); window.dispatchEvent(new Event("scroll"));   // the event is sent by hand: a hidden screen may not send it
        for (let i = 0; i < 40; i++) { await sl(150); if (isLogin()) return {login: 1}; p = listProps() || p; if (p.orders.length !== n || !p.hasMore) break; if (calls() > c0 && ++end >= 4) break; if (i % 10 === 9) { window.scrollTo(0, 0); window.scrollTo(0, document.documentElement.scrollHeight); window.dispatchEvent(new Event("scroll")); } }
        if (p.orders.length === n && end >= 4) break;
        if (p.orders.length === n) { if (++still >= 3) { cut = 1; break; } } else still = 0;
      }
      if (!usable(p)) return null;
      let bad = 0;
      for (const o of p.orders) {
        if (o.status !== "POLICY_CREATED") continue;
        const w = when(o), d = ymd(w); if (d < from) continue;
        const tm = pad(w.getHours()) + ":" + pad(w.getMinutes()), model = String(o.device.name || "").trim().slice(0, 80);
        const imei = (String(o.device.serial_number || "").replace(/\s/g, "").match(/\d{15}/) || [""])[0];
        const amt = parseFloat(String(o.plan.settle_with_acko ?? "").replace(/[^\d.]/g, "")) || 0;
        if (!amt) bad++;
        const ih = imei ? await sha("ld-imei|" + imei) : await sha("ld-tx|" + d + tm + model);
        mem.rows[ih] = {d, tm, model, plan: String(o.plan.plan_name).slice(0, 80), amt, ih, ni: imei ? 0 : 1};
      }
      if (!cut) mem.full = today;
      for (const k in mem.rows) if (mem.rows[k].d < from) delete mem.rows[k];
      try { localStorage.setItem("crmList", JSON.stringify(mem)) } catch (e) {}
      const rows = Object.values(mem.rows).sort((a, b) => (b.d + b.tm).localeCompare(a.d + a.tm));
      return {ok: 1, more: cut, src: "list", total: rows.length, listed: p.orders.length, oldest: rows.length ? rows[rows.length - 1].d : "", rows, noamt: bad, fail: []};
    };

    // 1) wait for the home page Transactions list. ACKO makes 7 calls one after another before showing it, so a slow day needs well over 20 s.
    let ok = false, picked = false;
    for (let i = 0; i < 150; i++) {
      if (isLogin()) return out({login: 1});
      const lp = listProps();
      if (lp) { if (usable(lp)) { const o = await readList(); if (o) return out(o); } ok = true; break; }
      if (/Transactions/.test(document.body.innerText) && DT.test(document.body.innerText)) { ok = true; break; }
      if (!picked && /^\/partners\/?$/.test(location.pathname)) {   // "Select Partner" screen (IDs that have more than one brand): choose OPPO
        const b = [...document.querySelectorAll("button")].find(b => /^oppo\b/i.test(txt(b))); if (b) { picked = true; b.click(); }
      }
      await sl(500);
    }
    if (!ok) {
      if (!window.__crmTriedHome && !/^\/embedded\/oppo(\/dashboard)?\/?$|^\/partners/.test(location.pathname)) return out({go: "https://pos.acko.com/embedded/oppo/"});
      const labels = [...new Set([...document.querySelectorAll("button,a,h1,h2,h3,[role=tab]")].map(txt).filter(t => t && t.length < 40))].slice(0, 40);
      return out({err: "no-list", path: location.pathname, labels});
    }
    // 2) list rows: smallest elements holding a date-time and COMPLETED (customer mobile is never read out)
    const rowEls = () => {
      const c = [...document.querySelectorAll("a,li,div,[role=button]")].filter(e => DT.test(txt(e)) && /COMPLETED|FAILED|PENDING|CANCEL/i.test(txt(e)) && (txt(e).match(new RegExp(DT.source, "gi")) || []).length === 1);
      return c.filter(e => !c.some(o => o !== e && e.contains(o)));
    };
    // more rows load on scroll (page or an inner scroller) or behind a "load more" button: keep going back to the 1st of the month
    const scrollers = () => [document.scrollingElement, ...[...document.querySelectorAll("*")].filter(e => e.scrollHeight > e.clientHeight + 40 && ["auto", "scroll"].includes(getComputedStyle(e).overflowY))];
    let last = -1, same = 0;
    for (let i = 0; i < 80; i++) {
      const rs = rowEls(); const oldest = rs.length ? toDate(txt(rs[rs.length - 1]).match(DT)) : today;
      if (oldest < from || Date.now() - T0 > 60000) break;   // always leave time to read some sales
      if (rs.length === last) { if (++same >= 3) break; } else same = 0;
      last = rs.length;
      scrollers().forEach(e => e.scrollTop = e.scrollHeight);
      window.scrollTo(0, document.body.scrollHeight);
      const more = [...document.querySelectorAll("button,a,[role=button]")].find(b => /^(load|show|view)\s*more|^see\s*more|^more$/i.test(txt(b)));
      if (more) more.click();
      await sl(1200);
    }
    window.scrollTo(0, 0); scrollers().forEach(e => e.scrollTop = 0);
    const keyOf = t => { const m = t.match(DT); const model = t.split("\n").map(s => s.trim()).filter(s => s && !DT.test(s) && !/^\d{6,}$/.test(s) && !/^(COMPLETED|FAILED|PENDING|CANCEL)/i.test(s)).join(" ").slice(0, 80); return {d: toDate(m), tm: pad(+m[3] % 12 + (/pm/i.test(m[5]) ? 12 : 0)) + ":" + m[4], model}; };
    const want = rowEls().map(e => ({...keyOf(txt(e)), done: /COMPLETED/i.test(txt(e))})).filter(r => r.done && r.d >= from);
    const all = rowEls().map(e => keyOf(txt(e)));
    // sales already read on an earlier sync are kept on this phone (portal storage), so only new ones are opened
    let seenTx = {}; try { seenTx = JSON.parse(localStorage.getItem("crmTx") || "{}") } catch (e) {}
    const kk = w => w.d + "|" + w.tm + "|" + w.model;
    // 3) open each sale, read plan / amount / IMEI, go back
    const rows = [], fail = [];
    const listUrl = location.href;
    let more = 0;
    for (const w of want) {
      if (seenTx[kk(w)]) { rows.push(seenTx[kk(w)]); continue; }
      if (Date.now() - T0 > 100000) { more = 1; continue; }
      let el = rowEls().find(e => { const k = keyOf(txt(e)); return k.d === w.d && k.tm === w.tm && k.model === w.model; });
      if (!el) { fail.push("row"); continue; }
      const before = location.href;
      (el.querySelector("a,[role=button]") || el).click();
      let t = "";
      for (let i = 0; i < 30; i++) { await sl(400); t = document.body.innerText; if (location.href !== before || /IMEI/i.test(t) && !/Transactions/.test(t)) { await sl(900); t = document.body.innerText; break; } }
      const L = t.split("\n").map(s => s.trim()).filter(Boolean);
      const after = lab => { const i = L.findIndex(s => lab.test(s)); if (i < 0) return ""; const same = L[i].replace(lab, "").replace(/^[\s:.-]+/, ""); return same || L[i + 1] || ""; };
      const imei = ((t.replace(/(\d)\s+(?=\d)/g, "$1").match(/IMEI[^\d]{0,30}(\d{15})/i) || t.replace(/(\d)\s+(?=\d)/g, "$1").match(/\b(\d{15})\b/) || [])[1]) || "";
      const PK = /extended\s*warrant|screen\s*damage|screen\s*protect|total\s*damage|accidental|adld|otsr/i;
      const planRaw = L.find(s => PK.test(s) && s.length < 90) || after(/^(plan\s*name|plan\s*type|product\s*name|protection\s*plan)\s*:?$/i);
      const amtTxt = after(/^(amount|premium|plan\s*(price|amount)|total|price|paid)\b/i) || ((t.match(/₹\s?[\d,]+(\.\d{1,2})?/) || [""])[0]);
      const amt = parseFloat(String(amtTxt).replace(/[^\d.]/g, "")) || 0;
      const labels = L.filter(s => s.length < 30 && /^[A-Za-z][A-Za-z .()/&-]+:?$/.test(s)).slice(0, 30);   // field names only, for fixing the reader
      if (imei || planRaw) { const r = {d: w.d, tm: w.tm, model: w.model, plan: planRaw.slice(0, 80), amt, ih: imei ? await sha("ld-imei|" + imei) : await sha("ld-tx|" + w.d + w.tm + w.model), ni: imei ? 0 : 1}; rows.push(r); if (planRaw && amt) { seenTx[kk(w)] = r; try { localStorage.setItem("crmTx", JSON.stringify(seenTx)) } catch (e) {} } }
      else fail.push(labels.join("|"));
      // back to the list
      if (location.href !== listUrl) { history.back(); for (let i = 0; i < 30 && !/Transactions/.test(document.body.innerText); i++) await sl(400); await sl(800); }
      else { const x = [...document.querySelectorAll("button,[aria-label]")].find(b => /close|back/i.test(b.getAttribute("aria-label") || txt(b))); if (x) { x.click(); await sl(1000); } }
    }
    out({ok: 1, more, src: "tx", total: want.length, listed: all.length, oldest: all.length ? all[all.length - 1].d : "", rows, fail: fail.slice(0, 3)});
  } catch (e) { out({err: String(e && e.message || e).slice(0, 200)}); }
})();

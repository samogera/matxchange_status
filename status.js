// MatXchange status page. Static: reads config.json and data/*.json, which GitHub Actions updates every few minutes.
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const get = (u) => fetch(u + (u.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

  const TZ = "Africa/Nairobi", EAT = 3 * 3600e3;
  const ymd = (ms) => new Date(ms + EAT).toISOString().slice(0, 10);
  const dayStart = (key) => Date.parse(key + "T00:00:00Z") - EAT;
  const fDay = (key) => new Date(key + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const fMonth = (y, m) => new Date(Date.UTC(y, m, 15)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const fTime = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const fShort = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: TZ });
  const fWhen = (iso) => `${fShort(iso)}, ${fTime(iso)} EAT`;
  const span = (i) => {
    const a = i.started_at, b = i.resolved_at;
    if (!b) return `Since ${fWhen(a)}`;
    return fShort(a) === fShort(b) ? `${fShort(a)}, ${fTime(a)} – ${fTime(b)} EAT` : `${fWhen(a)} – ${fWhen(b)}`;
  };
  const dur = (i) => {
    const m = Math.max(1, Math.round(((i.resolved_at ? Date.parse(i.resolved_at) : Date.now()) - Date.parse(i.started_at)) / 60000));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + " min" : ""}`.trim();
  };
  const IMPACT_LABEL = { minor: "Partial outage", major: "Outage", critical: "Major outage", maintenance: "Maintenance" };
  const STATE_LABEL = { up: "Operational", degraded: "Slow", partial: "Partial outage", down: "Outage", none: "No data" };
  const BANNER = { up: "All Systems Operational", degraded: "Some systems are slow", partial: "Some systems are partly down", down: "Some systems are down", none: "Checking systems…" };

  const dayState = (d) => {
    if (!d) return "none";
    const t = (d.up || 0) + (d.degraded || 0) + (d.partial || 0) + (d.down || 0);
    if (!t) return "none";
    if ((d.down || 0) / t >= 0.05) return "down";
    if (d.down || d.partial) return "partial";
    if ((d.degraded || 0) / t >= 0.2) return "degraded";
    return "up";
  };
  const uptime = (days, keys) => {
    let ok = 0, tot = 0;
    for (const k of keys) { const v = days?.[k]; if (!v) continue; const t = (v.up || 0) + (v.degraded || 0) + (v.partial || 0) + (v.down || 0); tot += t; ok += (v.up || 0) + (v.degraded || 0) + (v.partial || 0) * 0.5; }
    if (!tot) return null;
    const p = (100 * ok) / tot;
    return p === 100 ? "100" : p >= 99.99 ? "99.99" : p.toFixed(2);
  };
  const incOnDay = (incs, compId, key) => {
    const a = dayStart(key), b = a + 864e5;
    return incs.filter((i) => (!compId || i.components?.includes(compId)) && Date.parse(i.started_at) < b && (i.resolved_at ? Date.parse(i.resolved_at) : Date.now()) >= a);
  };

  // ---------- popover ----------
  const pop = $("#pop"), popBody = $("#pop-body");
  let popFor = null;
  function closePop() { if (!pop || pop.hidden) return; pop.hidden = true; popFor?.setAttribute("aria-expanded", "false"); popFor = null; }
  function openPop(el, html) {
    if (popFor === el) return closePop();
    closePop();
    popBody.innerHTML = html; pop.hidden = false; popFor = el; el.setAttribute("aria-expanded", "true");
    const r = el.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, sx = scrollX, sy = scrollY;
    const cx = r.left + r.width / 2;
    const left = Math.min(document.documentElement.clientWidth - w - 12, Math.max(12, cx - w / 2));
    const below = r.bottom + h + 16 < innerHeight || r.top < h + 16;
    pop.className = "pop " + (below ? "below" : "above");
    pop.style.left = left + sx + "px";
    pop.style.top = (below ? r.bottom + 12 : r.top - h - 12) + sy + "px";
    pop.style.setProperty("--ax", Math.max(16, Math.min(w - 16, cx - left)) + "px");
  }
  if (pop) {
    $(".pop-x", pop).addEventListener("click", closePop);
    document.addEventListener("click", (e) => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest("[data-pop]")) closePop(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closePop(); closeSub(); } });
    addEventListener("resize", closePop);
  }
  const dayPopHtml = (key, state, incs) => {
    const head = `<b>${fDay(key)}</b>`;
    if (state === "none") return head + `<p>No checks recorded on this day.</p>`;
    if (!incs.length) return head + `<p>${state === "degraded" ? "Slower than usual, but no downtime recorded on this day." : "No downtime recorded on this day."}</p>`;
    return head + incs.map((i) => `<div class="pi"><strong>${esc(i.title)}</strong><span>${esc(IMPACT_LABEL[i.impact] || "Incident")} · ${dur(i)} · ${esc(span(i))}</span></div>`).join("");
  };

  // ---------- subscribe ----------
  const subBtn = $(".sub-btn"), subMenu = $("#sub-menu");
  function closeSub() { if (subMenu && !subMenu.hidden) { subMenu.hidden = true; subBtn.setAttribute("aria-expanded", "false"); } }
  subBtn?.addEventListener("click", (e) => { e.stopPropagation(); const o = subMenu.hidden; subMenu.hidden = !o; subBtn.setAttribute("aria-expanded", String(o)); });
  document.addEventListener("click", (e) => { if (subMenu && !subMenu.contains(e.target)) closeSub(); });

  // ---------- data ----------
  let cfg, base, sum, hist, incs, metrics;
  async function load(all) {
    cfg = cfg || (await get("config.json"));
    if (!cfg) return false;
    base = cfg.data_base || "data/";
    const em = $("#sub-email");
    if (em) em.href = `mailto:${cfg.support_email}?subject=${encodeURIComponent("Subscribe me to " + cfg.name + " status updates")}`;
    [sum, hist, incs, metrics] = await Promise.all([get(base + "summary.json"), get(base + "history.json"), get(base + "incidents.json"), all ? get(base + "metrics.json") : Promise.resolve(metrics)]);
    incs = (incs || []).slice().sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
    hist = hist || {};
    return true;
  }
  const comps = () => cfg.components;
  const nameOf = (id) => comps().find((c) => c.id === id)?.name || id;

  // ---------- home ----------
  const phone = () => matchMedia("(max-width: 600px)").matches;
  function renderHome() {
    const now = Date.now();
    const cur = Object.fromEntries((sum?.components || []).map((c) => [c.id, c.state]));
    const checked = sum?.checked_at ? Date.parse(sum.checked_at) : 0;
    const stale = !checked || now - checked > 45 * 60000;
    const overall = checked ? sum.overall : "none";

    // Active incidents first, like a news flash.
    const open = incs.filter((i) => !i.resolved_at);
    $("#active").innerHTML = open.map((i) => `<article class="inc-live ${esc(i.impact)}" id="${esc(i.id)}"><h3>${esc(i.title)}</h3>${(i.updates || []).map((u) => `<div class="upd"><b>${esc(u.status)}</b><p>${esc(u.body)}</p><small>${fWhen(u.at)}</small></div>`).join("")}</article>`).join("");

    const ob = $("#overall");
    ob.className = "banner " + overall;
    $("#overall-t").textContent = BANNER[overall];
    let st = $(".stale");
    if (checked && stale) {
      if (!st) { st = document.createElement("p"); st.className = "stale"; ob.after(st); }
      st.textContent = `Last check ${fWhen(sum.checked_at)}. Checks are running late, so this may be out of date.`;
    } else st?.remove();

    // Component rows, 90 days on a laptop and 30 on a phone.
    const DAYS = phone() ? 30 : 90;
    const keys = []; for (let i = DAYS - 1; i >= 0; i--) keys.push(ymd(now - i * 864e5));
    $(".lede").firstChild.textContent = `Uptime over the past ${DAYS} days. `;
    const row = (c) => {
      const days = hist[c.id] || {};
      const state = cur[c.id] || "none";
      const bars = keys.map((k) => { const s = dayState(days[k]); return `<button type="button" class="bar ${s}" data-pop data-comp="${esc(c.id)}" data-day="${k}" data-state="${s}" aria-label="${fDay(k)}: ${STATE_LABEL[s]}" aria-expanded="false"></button>`; }).join("");
      const pct = uptime(days, keys);
      return `<div class="comp" data-id="${esc(c.id)}">
        <div class="comp-top"><span class="nm">${esc(c.name)}</span><button type="button" class="q" aria-expanded="false" aria-label="What is ${esc(c.name)}?" data-desc>?</button><span class="st ${state}">${STATE_LABEL[state]}</span></div>
        <p class="desc" hidden>${esc(c.description)}</p>
        <div class="bars">${bars}</div>
        <div class="axis"><span>${DAYS} days ago</span><i></i><span class="pct">${pct === null ? "No data yet" : pct + "% uptime"}</span><i></i><span>Today</span></div></div>`;
    };
    const html = [], groups = {};
    for (const c of comps()) {
      if (!c.group) { html.push(row(c)); continue; }
      if (!groups[c.group]) { groups[c.group] = []; html.push({ group: c.group }); }
      groups[c.group].push(c);
    }
    $("#components").innerHTML = html.map((h) => {
      if (typeof h === "string") return h;
      const kids = groups[h.group];
      const worst = ["down", "partial", "degraded", "up"].find((s) => kids.some((k) => (cur[k.id] || "none") === s)) || "none";
      const merged = {}; for (const k of kids) for (const [d, v] of Object.entries(hist[k.id] || {})) { const m = (merged[d] ??= { up: 0, degraded: 0, partial: 0, down: 0 }); for (const x in m) m[x] += v[x] || 0; }
      const bars = keys.map((k) => { const s = dayState(merged[k]); return `<button type="button" class="bar ${s}" data-pop data-comp="${esc(kids.map((x) => x.id).join(","))}" data-day="${k}" data-state="${s}" aria-label="${fDay(k)}: ${STATE_LABEL[s]}" aria-expanded="false"></button>`; }).join("");
      const pct = uptime(merged, keys);
      const gid = "g-" + h.group.replace(/\W+/g, "-").toLowerCase();
      return `<div class="comp group"><div class="comp-top"><button type="button" class="tog" aria-expanded="false" aria-controls="${gid}" aria-label="Show ${esc(h.group)} services">+</button><span class="nm">${esc(h.group)}</span><span class="st ${worst}">${STATE_LABEL[worst]}</span></div>
        <div class="bars">${bars}</div><div class="axis"><span>${DAYS} days ago</span><i></i><span class="pct">${pct === null ? "No data yet" : pct + "% uptime"}</span><i></i><span>Today</span></div>
        <div class="group-kids" id="${gid}" hidden>${kids.map(row).join("")}</div></div>`;
    }).join("");

    $("#checked").textContent = checked ? `Last checked ${fWhen(sum.checked_at)}` : "Waiting for the first check";
    renderPast();
    renderMetrics();
  }

  function renderPast() {
    const now = Date.now(), out = [];
    for (let i = 0; i < 15; i++) {
      const key = ymd(now - i * 864e5), a = dayStart(key), b = a + 864e5;
      const list = incs.filter((x) => Date.parse(x.started_at) >= a && Date.parse(x.started_at) < b);
      out.push(`<div class="day"><h3>${fDay(key).replace(/ (\d{4})$/, ", $1")}</h3>${list.length ? list.map(incHtml).join("") : `<p class="noinc">${i === 0 ? "No incidents reported today." : "No incidents reported."}</p>`}</div>`);
    }
    $("#past").innerHTML = out.join("");
  }
  function incHtml(i) {
    const ups = i.updates || [];
    const last = ups[0];
    return `<details class="inc ${esc(i.impact || "none")}" id="${esc(i.id)}"><summary><span class="t">${esc(i.title)}</span>
      <p class="sum">${esc(last ? last.body : "")}</p><span class="when">${esc(span(i))}</span>${ups.length > 1 ? ` <span class="more">· See all ${ups.length} updates</span>` : ""}</summary>
      ${ups.length > 1 ? ups.map((u) => `<div class="upd"><b>${esc(u.status)}</b><p>${esc(u.body)}</p><small>${fWhen(u.at)}</small></div>`).join("") : ""}</details>`;
  }

  let range = "day";
  function renderMetrics() {
    const box = $("#metrics");
    if (!box || !cfg.metrics?.length || !metrics) return;
    box.hidden = false;
    const now = Date.now() / 1000, win = { day: 86400, week: 7 * 86400, month: 30 * 86400 }[range], bucket = { day: 1800, week: 6 * 3600, month: 86400 }[range];
    $("#charts").innerHTML = cfg.metrics.map((m) => {
      const pts = (metrics[m.id] || []).filter(([t]) => now - t <= win);
      const b = new Map(); for (const [t, ms] of pts) { const k = Math.floor(t / bucket); const v = b.get(k) || [0, 0]; v[0] += ms; v[1]++; b.set(k, v); }
      const series = [...b.entries()].sort((x, y) => x[0] - y[0]).map(([k, [s, n]]) => [k * bucket + bucket / 2, s / n]);
      const avg = pts.length ? Math.round(pts.reduce((s, p) => s + p[1], 0) / pts.length) : null;
      const W = Math.max(280, ($("#charts").clientWidth || 600) - 46), H = 190, L = 4, R = 40, T = 10, B = 26;
      let body;
      if (series.length < 2) body = `<text class="empty" x="${(W - R) / 2}" y="${H / 2}" text-anchor="middle">Not enough data for this range yet</text>`;
      else {
        const max = Math.max(...series.map((p) => p[1])), top = Math.max(100, Math.ceil((max * 1.15) / 100) * 100);
        const x = (t) => L + ((t - (now - win)) / win) * (W - L - R), y = (v) => T + (1 - v / top) * (H - T - B);
        const ticksY = [0, top / 2, top].map((v) => `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tx" x="${W - R + 8}" y="${y(v) + 4}">${Math.round(v)}</text>`).join("");
        const tl = [0.25, 0.5, 0.75].map((f) => { const t = now - win + f * win; const d = new Date(t * 1000); const lab = range === "day" ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: TZ }); return `<text class="tx" x="${x(t)}" y="${H - 6}" text-anchor="middle">${lab}</text>`; }).join("");
        const d = series.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
        body = `${ticksY}<path class="ar" d="${d}L${x(series.at(-1)[0]).toFixed(1)},${y(0)}L${x(series[0][0]).toFixed(1)},${y(0)}Z"/><path class="ln" d="${d}"/>${tl}`;
      }
      return `<div class="chart"><div class="chart-top"><b>${esc(m.name)}</b><span>${avg === null ? "–" : avg + " ms"}</span></div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m.name)}, average ${avg ?? "unknown"} milliseconds">${body}</svg></div>`;
    }).join("");
  }

  function wireHome() {
    $("#components").addEventListener("click", (e) => {
      const q = e.target.closest("[data-desc]");
      if (q) { const d = q.closest(".comp").querySelector(".desc"); d.hidden = !d.hidden; q.setAttribute("aria-expanded", String(!d.hidden)); return; }
      const tog = e.target.closest(".tog") || (e.target.closest(".group > .comp-top") && $(".tog", e.target.closest(".group")));
      if (tog) { const k = document.getElementById(tog.getAttribute("aria-controls")); k.hidden = !k.hidden; tog.textContent = k.hidden ? "+" : "−"; tog.setAttribute("aria-expanded", String(!k.hidden)); return; }
      const bar = e.target.closest(".bar");
      if (bar) { const ids = bar.dataset.comp.split(","); const list = incs.filter((i) => i.components?.some((c) => ids.includes(c))); openPop(bar, dayPopHtml(bar.dataset.day, bar.dataset.state, incOnDay(list, null, bar.dataset.day))); }
    });
    $$(".seg button").forEach((b) => b.addEventListener("click", () => { range = b.dataset.range; $$(".seg button").forEach((x) => x.setAttribute("aria-selected", String(x === b))); renderMetrics(); }));
    let wasPhone = phone();
    let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (phone() !== wasPhone) { wasPhone = phone(); renderHome(); } else renderMetrics(); }, 200); });
    setInterval(async () => { if (document.hidden || (pop && !pop.hidden)) return; if (await load(true)) renderHome(); }, 60000);
    document.addEventListener("visibilitychange", async () => { if (!document.hidden && (await load(true))) renderHome(); });
  }

  // ---------- history ----------
  function wireHistory() {
    const tabs = { incidents: $("#tab-incidents"), uptime: $("#tab-uptime") };
    const show = (k) => { for (const [n, t] of Object.entries(tabs)) { t.setAttribute("aria-selected", String(n === k)); $("#panel-" + n).hidden = n !== k; } history.replaceState(null, "", "#" + k); closePop(); };
    tabs.incidents.addEventListener("click", () => show("incidents"));
    tabs.uptime.addEventListener("click", () => show("uptime"));
    show(location.hash === "#uptime" ? "uptime" : "incidents");

    const today = ymd(Date.now()), Y = +today.slice(0, 4), M = +today.slice(5, 7) - 1;
    const earliest = (() => { let min = today; for (const d of Object.values(hist)) for (const k of Object.keys(d)) if (k < min) min = k; for (const i of incs) { const k = ymd(Date.parse(i.started_at)); if (k < min) min = k; } return min; })();
    const maxBack = Math.max(0, (Y - +earliest.slice(0, 4)) * 12 + (M - (+earliest.slice(5, 7) - 1)));
    const pages = Math.floor(maxBack / 3) + 1;
    let pI = 0, pU = 0;
    const months = (p) => [0, 1, 2].map((j) => { const n = M - p * 3 - j; const y = Y + Math.floor(n / 12); return [y, ((n % 12) + 12) % 12]; });
    const mName = (y, m, yr) => new Date(Date.UTC(y, m, 15)).toLocaleDateString("en-GB", { month: phone() ? "short" : "long", ...(yr ? { year: "numeric" } : {}), timeZone: "UTC" });
    const label = (ms) => ms[2][0] === ms[0][0] ? `${mName(...ms[2])} – ${mName(...ms[0], true)}` : `${mName(...ms[2], true)} – ${mName(...ms[0], true)}`;
    const pager = (panel, p, set) => {
      const ms = months(p);
      $(".pg-label", panel).textContent = label(ms);
      const [prev, next] = $$(".pg", panel);
      prev.disabled = p >= pages - 1; next.disabled = p === 0;
      prev.onclick = () => set(p + 1); next.onclick = () => set(p - 1);
      return ms;
    };

    function drawIncidents() {
      const panel = $("#panel-incidents");
      const ms = pager(panel, pI, (p) => { pI = p; drawIncidents(); });
      $("#months").innerHTML = ms.map(([y, m]) => {
        const list = incs.filter((i) => { const k = ymd(Date.parse(i.started_at)); return +k.slice(0, 4) === y && +k.slice(5, 7) - 1 === m; });
        return `<div class="month"><h3>${fMonth(y, m)}</h3>${list.length ? list.map(incHtml).join("") : `<p class="noinc" style="color:var(--muted);margin:0">No incidents reported this month.</p>`}</div>`;
      }).join("");
    }

    const pick = $("#comp-pick");
    pick.innerHTML = comps().map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
    pick.addEventListener("change", drawUptime);
    function drawUptime() {
      closePop();
      const panel = $("#panel-uptime"), id = pick.value, days = hist[id] || {};
      const ms = pager(panel, pU, (p) => { pU = p; drawUptime(); });
      $("#cal").innerHTML = `<div class="cals">${ms.slice().reverse().map(([y, m]) => {
        const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;
        const keys = []; for (let d = 1; d <= n; d++) keys.push(`${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
        const pct = uptime(days, keys);
        const cells = Array(lead).fill(`<span class="cell blank"></span>`).concat(keys.map((k) => {
          if (k > today) return `<span class="cell future" aria-hidden="true"></span>`;
          const s = dayState(days[k]);
          return `<button type="button" class="cell ${s}" data-pop data-day="${k}" data-state="${s}" aria-label="${fDay(k)}: ${STATE_LABEL[s]}" aria-expanded="false"></button>`;
        })).join("");
        return `<div><div class="cal-h"><b>${fMonth(y, m)}</b><span>${pct === null ? "No data" : pct + "%"}</span></div><div class="grid7">${cells}</div></div>`;
      }).join("")}</div>`;
    }
    $("#cal").addEventListener("click", (e) => {
      const c = e.target.closest("button.cell"); if (!c) return;
      openPop(c, dayPopHtml(c.dataset.day, c.dataset.state, incOnDay(incs, pick.value, c.dataset.day)));
    });
    drawIncidents(); drawUptime();
    if (location.hash && location.hash.length > 1 && !["#uptime", "#incidents"].includes(location.hash)) { const el = document.getElementById(location.hash.slice(1)); if (el?.tagName === "DETAILS") { el.open = true; el.scrollIntoView({ block: "center" }); } }
  }

  (async () => {
    if (!(await load(document.body.dataset.page === "home"))) return;
    if (document.body.dataset.page === "home") {
      renderHome(); wireHome();
      if (location.hash.length > 1) { const el = document.getElementById(location.hash.slice(1)); if (el?.tagName === "DETAILS") el.open = true; el?.scrollIntoView({ block: "center" }); }
    } else wireHistory();
  })();
})();

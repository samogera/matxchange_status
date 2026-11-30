(async function () {
  const $ = (id) => document.getElementById(id);
  const get = (f) => fetch(f + "?t=" + Date.now(), { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
  const cfg = await get("config.json");
  if (!cfg) return;
  const base = cfg.data_base || "data/";
  const [sum, hist, inc] = await Promise.all([get(base + "summary.json"), get(base + "history.json"), get(base + "incidents.json")]);
  document.title = `System status · ${cfg.name}`;
  document.documentElement.style.setProperty("--brand", cfg.brand_color || "#232125");
  $("brandname").textContent = cfg.name;
  if (cfg.logo_url) { $("logo").src = cfg.logo_url; if (cfg.logo_invert_dark) $("logo").classList.add("invert-dark"); }
  if (cfg.favicon) $("fav").href = cfg.favicon;
  $("brand").href = cfg.site_url;
  $("eyebrow").textContent = `${cfg.name} status`;
  $("nav").innerHTML = (cfg.nav || []).map((n) => `<a href="${n.url}"${n.cta ? ' class="cta"' : ""}>${n.label}</a>`).join("");
  $("help").innerHTML = `Having trouble that isn't listed here? <a href="${cfg.support_url}">Contact support</a>.`;
  $("foot").innerHTML = `<span>© ${new Date().getFullYear()} ${cfg.legal_name || cfg.name}</span><span><a href="${cfg.site_url}">${cfg.site_url.replace(/^https?:\/\//, "")}</a> · Checked every 10 minutes</span>`;

  const label = { up: "All systems operational", degraded: "Some systems are slow", partial: "Partial outage", down: "Major outage", none: "Waiting for the first check" };
  const short = { up: "Operational", degraded: "Degraded", partial: "Partial outage", down: "Major outage" };
  const overall = sum && sum.checked_at ? sum.overall : "none";
  $("overall").className = "overall " + overall;
  $("overall-title").textContent = label[overall];
  $("overall-time").textContent = sum && sum.checked_at ? "Last updated " + new Date(sum.checked_at).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" }) + " EAT" : "";
  const now = (sum && sum.components) || [];

  const dayState = (d) => {
    if (!d) return "none";
    const total = (d.up || 0) + (d.degraded || 0) + (d.partial || 0) + (d.down || 0);
    if (!total) return "none";
    if ((d.down || 0) / total >= 0.05) return "down";
    if (d.down || d.partial) return "partial";
    if ((d.degraded || 0) / total >= 0.1) return "degraded";
    return "up";
  };
  const fmt = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });

  function render(days) {
    const today = new Date();
    const list = [];
    for (let i = days - 1; i >= 0; i--) list.push(new Date(today.getTime() - i * 864e5).toISOString().slice(0, 10));
    $("components").innerHTML = cfg.components.map((c) => {
      const h = (hist && hist[c.id]) || {};
      let ok = 0, tot = 0;
      const bars = list.map((d) => {
        const v = h[d]; const st = dayState(v);
        if (v) { const t = (v.up || 0) + (v.degraded || 0) + (v.partial || 0) + (v.down || 0); tot += t; ok += (v.up || 0) + (v.degraded || 0) + (v.partial || 0) * 0.5; }
        const tip = `${fmt(d)}: ${st === "none" ? "No data" : short[st]}${v && st !== "up" && st !== "none" ? ` (${v.down || 0} failed checks)` : ""}`;
        return `<button type="button" class="bar ${st}" data-tip="${tip}" aria-label="${tip}"></button>`;
      }).join("");
      const cur = (now.find((x) => x.id === c.id) || {}).state || "up";
      const pct = tot ? (100 * ok / tot).toFixed(2) + "% uptime" : "No data yet";
      return `<article class="comp"><div class="comp-head"><b>${c.name}</b><span class="st ${cur}">${short[cur] || "Operational"}</span></div><p>${c.description}</p>
        <div class="bars">${bars}</div><div class="bars-foot"><span>${days} days ago</span><span class="pct">${pct}</span><span>Today</span></div></article>`;
    }).join("");
  }
  render(30);
  document.querySelectorAll(".range button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".range button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    render(Number(b.dataset.days));
  }));

  const tip = $("tip");
  const show = (e) => { const t = e.target.closest("[data-tip]"); if (!t) return; tip.textContent = t.dataset.tip; tip.hidden = false; const r = t.getBoundingClientRect(); tip.style.left = Math.min(window.innerWidth - tip.offsetWidth - 8, Math.max(8, r.left + r.width / 2 - tip.offsetWidth / 2)) + "px"; tip.style.top = (r.top - tip.offsetHeight - 8) + "px"; };
  $("components").addEventListener("mouseover", show); $("components").addEventListener("focusin", show);
  $("components").addEventListener("mouseout", () => { tip.hidden = true; }); $("components").addEventListener("focusout", () => { tip.hidden = true; });

  const names = Object.fromEntries(cfg.components.map((c) => [c.id, c.name]));
  const recent = (inc || []).filter((i) => !i.resolved_at || (Date.now() - Date.parse(i.resolved_at)) / 864e5 <= 14);
  const when = (s) => new Date(s).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" });
  const dur = (a, b) => { const m = Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  $("incidents").innerHTML = recent.length ? recent.map((i) => `<div class="inc${i.resolved_at ? "" : " open"}"><b>${i.title}</b><span>${i.resolved_at ? `Resolved · ${when(i.started_at)} to ${when(i.resolved_at)} (${dur(i.started_at, i.resolved_at)})` : `Ongoing since ${when(i.started_at)} · we're working on it`}</span></div>`).join("")
    : `<p class="muted">No incidents reported in the last 14 days.</p>`;
  setTimeout(() => location.reload(), 5 * 60 * 1000);
})();

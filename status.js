(async function () {
  const $ = (id) => document.getElementById(id);
  const get = (f) => fetch(f + "?t=" + Date.now(), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const cfg = await get("config.json");
  if (!cfg) return;
  const base = cfg.data_base || "data/";
  const [sum, hist] = await Promise.all([get(base + "summary.json"), get(base + "history.json")]);
  document.title = `${cfg.name} status`;
  if (cfg.logo_url) { $("logo").src = cfg.logo_url; $("logo").alt = cfg.name; if (cfg.logo_invert_dark) $("logo").classList.add("invert-dark"); }
  if (!cfg.logo_has_name) $("brandname").textContent = cfg.name;
  document.documentElement.style.setProperty("--brand", cfg.brand_color || "inherit");
  if (cfg.favicon) $("fav").href = cfg.favicon;

  const label = { up: "All systems operational", degraded: "Some systems slow", partial: "Partial outage", down: "Major outage", none: "Checking" };
  const short = { up: "Operational", degraded: "Degraded", partial: "Partial outage", down: "Down" };
  const overall = sum && sum.checked_at ? sum.overall : "none";
  $("overall").className = "pill " + overall;
  $("overall").textContent = label[overall];
  if (sum && sum.checked_at) $("updated").textContent = "Updated " + new Date(sum.checked_at).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" }) + " EAT";
  const now = (sum && sum.components) || [];

  const dayState = (d) => {
    if (!d) return "none";
    const t = (d.up || 0) + (d.degraded || 0) + (d.partial || 0) + (d.down || 0);
    if (!t) return "none";
    if ((d.down || 0) / t >= 0.05) return "down";
    if (d.down || d.partial) return "partial";
    if ((d.degraded || 0) / t >= 0.1) return "degraded";
    return "up";
  };
  const fmt = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-KE", { day: "numeric", month: "short" });
  const DAYS = 30, today = Date.now(), list = [];
  for (let i = DAYS - 1; i >= 0; i--) list.push(new Date(today - i * 864e5).toISOString().slice(0, 10));

  $("components").innerHTML = cfg.components.map((c) => {
    const h = (hist && hist[c.id]) || {};
    let ok = 0, tot = 0;
    const bars = list.map((d) => {
      const v = h[d], st = dayState(v);
      if (v) { const t = (v.up || 0) + (v.degraded || 0) + (v.partial || 0) + (v.down || 0); tot += t; ok += (v.up || 0) + (v.degraded || 0) + (v.partial || 0) * 0.5; }
      const tip = `${fmt(d)}: ${st === "none" ? "No data" : short[st]}`;
      return `<button type="button" class="bar ${st}" data-tip="${tip}" aria-label="${tip}"></button>`;
    }).join("");
    const cur = (now.find((x) => x.id === c.id) || {}).state || "up";
    const pct = tot ? `${(100 * ok / tot).toFixed(2)}% in the last ${DAYS} days` : "No data yet";
    return `<section class="comp"><div class="comp-top"><b>${c.name}</b><span class="pill ${cur}">${short[cur] || "Operational"}</span></div>
      <div class="comp-sub"><span>${c.description}</span><span>${pct}</span></div><div class="bars">${bars}</div></section>`;
  }).join("");

  const tip = $("tip"), box = $("components");
  const show = (e) => { const t = e.target.closest("[data-tip]"); if (!t) return; tip.textContent = t.dataset.tip; tip.hidden = false; const r = t.getBoundingClientRect(); tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, r.left + r.width / 2 - tip.offsetWidth / 2)) + "px"; tip.style.top = r.top - tip.offsetHeight - 8 + "px"; };
  const hide = () => { tip.hidden = true; };
  box.addEventListener("mouseover", show); box.addEventListener("focusin", show); box.addEventListener("mouseout", hide); box.addEventListener("focusout", hide);
  setTimeout(() => location.reload(), 5 * 60 * 1000);
})();

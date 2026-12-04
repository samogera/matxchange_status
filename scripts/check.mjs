// Checks every service straight from GitHub's servers (not through matxchange.co.ke), then updates data/*.json
// and feed.xml for the status page. Runs in GitHub Actions; no dependencies, Node 20 fetch only.
// Incidents written by hand in data/incidents.json (no "auto": true) are kept as they are.
import { readFile, writeFile } from "node:fs/promises";

const file = (p) => new URL(`../${p}`, import.meta.url);
const cfg = JSON.parse(await readFile(file("config.json"), "utf8"));
const load = async (p, d) => { try { return JSON.parse(await readFile(file(p), "utf8")); } catch { return d; } };
const now = new Date();
const day = new Date(now.getTime() + 3 * 3600e3).toISOString().slice(0, 10); // East Africa Time
const SLOW = 3000;

const okIf = { "200": (s) => s === 200, "2xx3xx": (s) => s >= 200 && s < 400, lt500: (s) => s > 0 && s < 500 };
async function probe(p) {
  const url = p.url.replace("{supabase}", cfg.supabase_url);
  const headers = { "User-Agent": "matxchange-status (+https://github.com/samogera/matxchange_status)" };
  if (p.supabase) headers.apikey = cfg.supabase_key;
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(15000) });
    return { ok: okIf[p.ok ?? "lt500"](r.status), ms: Date.now() - t0 };
  } catch { return { ok: false, ms: Date.now() - t0 }; }
}

// Run each probe once, retrying a failure after 20 s so one dropped request doesn't open an incident.
const probeRes = {};
for (const [id, p] of Object.entries(cfg.probes)) {
  let r = await probe(p);
  if (!r.ok) { await new Promise((ok) => setTimeout(ok, 20000)); r = await probe(p); }
  probeRes[id] = r;
}

const results = cfg.components.map((c) => {
  const rs = c.probes.map((id) => probeRes[id]).filter(Boolean);
  const bad = rs.filter((r) => !r.ok).length;
  const ms = Math.max(0, ...rs.map((r) => r.ms));
  const state = bad === rs.length ? "down" : bad ? "partial" : ms > (c.slow_ms ?? SLOW) ? "degraded" : "up";
  return { id: c.id, state, ms };
});

// Daily counts per component, kept for 400 days for the history page.
const history = await load("data/history.json", {});
for (const r of results) {
  const days = (history[r.id] ??= {});
  const d = (days[day] ??= { up: 0, degraded: 0, partial: 0, down: 0 });
  d[r.state] = (d[r.state] ?? 0) + 1;
  for (const k of Object.keys(days)) if ((now - new Date(k)) / 864e5 > 400) delete days[k];
}
for (const k of Object.keys(history)) if (!cfg.components.some((c) => c.id === k)) delete history[k];

// Response times, kept for 30 days.
const metrics = await load("data/metrics.json", {});
for (const m of cfg.metrics ?? []) {
  const r = probeRes[m.probe];
  const pts = (metrics[m.id] ??= []);
  if (r?.ok) pts.push([Math.round(now.getTime() / 1000), r.ms]);
  metrics[m.id] = pts.filter(([t]) => now.getTime() / 1000 - t <= 30 * 86400);
}

// Incidents open when a component fails and resolve when it recovers.
const incidents = await load("data/incidents.json", []);
const names = Object.fromEntries(cfg.components.map((c) => [c.id, c.name]));
for (const r of results) {
  const open = incidents.find((i) => i.auto && !i.resolved_at && i.components?.includes(r.id));
  const bad = r.state === "down" || r.state === "partial";
  if (bad && !open) {
    const major = r.state === "down";
    incidents.unshift({
      id: `${r.id}-${now.getTime()}`, auto: true, components: [r.id],
      title: major ? `${names[r.id]} unavailable` : `${names[r.id]} partly unavailable`,
      impact: major ? "major" : "minor", status: "investigating", started_at: now.toISOString(), resolved_at: null,
      updates: [{ at: now.toISOString(), status: "investigating", body: `We're seeing problems with ${names[r.id]} and are looking into it. We'll post an update here soon.` }],
    });
  } else if (bad && open && r.state === "down" && open.impact === "minor") {
    open.impact = "major"; open.title = `${names[r.id]} unavailable`;
    open.updates.unshift({ at: now.toISOString(), status: "investigating", body: `${names[r.id]} is now fully unavailable. We're working on it.` });
  } else if (!bad && open) {
    open.status = "resolved"; open.resolved_at = now.toISOString();
    open.updates.unshift({ at: now.toISOString(), status: "resolved", body: `${names[r.id]} is working normally again. This incident has been resolved.` });
  }
}
const keep = incidents.filter((i) => !i.resolved_at || (now - new Date(i.resolved_at)) / 864e5 <= 400);

const worst = ["down", "partial", "degraded"].find((s) => results.some((r) => r.state === s)) ?? "up";
const json = (v, pretty) => JSON.stringify(v, null, pretty ? 1 : 0) + "\n";
await writeFile(file("data/summary.json"), json({ checked_at: now.toISOString(), overall: worst, components: results }, true));
await writeFile(file("data/history.json"), json(history));
await writeFile(file("data/metrics.json"), json(metrics));
await writeFile(file("data/incidents.json"), json(keep, true));

// Atom feed so people can follow updates in a feed reader or Slack.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const page = cfg.status_url ?? "https://samogera.github.io/matxchange_status/";
const entries = keep.slice(0, 30).map((i) => `<entry><id>${esc(page)}#${esc(i.id)}</id><title>${esc(i.title)}</title><updated>${esc(i.updates?.[0]?.at ?? i.started_at)}</updated><link href="${esc(page)}#${esc(i.id)}"/><content type="html">${esc((i.updates ?? []).map((u) => `<p><b>${u.status}</b> ${u.body}</p>`).join(""))}</content></entry>`).join("");
await writeFile(file("feed.xml"), `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><id>${esc(page)}</id><title>${esc(cfg.name)} status</title><updated>${now.toISOString()}</updated><link href="${esc(page)}"/>${entries}</feed>\n`);

console.log(worst, results.map((r) => `${r.id}:${r.state}:${r.ms}ms`).join(" "));

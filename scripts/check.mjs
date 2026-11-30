// Runs every 10 minutes in GitHub Actions: checks every service, then updates data/*.json for the status page.
// No dependencies: Node 20 fetch only.
import { readFile, writeFile } from "node:fs/promises";

const cfg = JSON.parse(await readFile(new URL("../config.json", import.meta.url), "utf8"));
const now = new Date();
const day = now.toISOString().slice(0, 10);
const load = async (f, d) => { try { return JSON.parse(await readFile(new URL(`../data/${f}`, import.meta.url), "utf8")); } catch { return d; } };

async function probe(url, okIf = (s) => s >= 200 && s < 400) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "User-Agent": "status-check (+https://github.com)" } });
    const ms = Date.now() - t0;
    return { ok: okIf(r.status), ms, status: r.status, body: r.headers.get("content-type")?.includes("json") ? await r.json().catch(() => null) : null };
  } catch (e) { return { ok: false, ms: Date.now() - t0, status: 0, body: null }; }
}

// 1. The app's own health endpoint reports each internal service.
const health = await probe(cfg.health_url, (s) => s === 200 || s === 503);
const byId = new Map((health.body?.checks ?? []).map((c) => [c.id, c]));

// 2. Each public component is a page check or a group of health checks.
const results = [];
for (const c of cfg.components) {
  let state = "up", ms = null;
  if (c.url) {
    const r = await probe(c.url);
    ms = r.ms;
    state = !r.ok ? "down" : r.ms > (c.slow_ms ?? 3000) ? "degraded" : "up";
  }
  if (c.checks?.length) {
    if (!health.body) state = "down";
    else {
      const parts = c.checks.map((id) => byId.get(id)).filter(Boolean);
      if (!parts.length) state = state;
      else if (parts.every((p) => p.state === "down")) state = "down";
      else if (parts.some((p) => p.state === "down")) state = state === "down" ? "down" : "partial";
      else if (parts.some((p) => p.state === "degraded") && state === "up") state = "degraded";
      ms = ms ?? Math.max(...parts.map((p) => p.ms ?? 0));
    }
  }
  results.push({ id: c.id, state, ms });
}

// 3. Daily history (90 days) per component.
const history = await load("history.json", {});
for (const r of results) {
  const days = (history[r.id] ??= {});
  const d = (days[day] ??= { up: 0, degraded: 0, partial: 0, down: 0 });
  d[r.state] = (d[r.state] ?? 0) + 1;
  for (const k of Object.keys(days)) if ((now - new Date(k)) / 864e5 > 92) delete days[k];
}

// 4. Incidents open when a component goes down and close when it recovers.
const incidents = await load("incidents.json", []);
const names = Object.fromEntries(cfg.components.map((c) => [c.id, c.name]));
for (const r of results) {
  const open = incidents.find((i) => i.component === r.id && !i.resolved_at);
  const bad = r.state === "down" || r.state === "partial";
  if (bad && !open) incidents.unshift({ id: `${r.id}-${now.getTime()}`, component: r.id, title: `${names[r.id]}: ${r.state === "down" ? "outage" : "partial outage"}`, severity: r.state === "down" ? "major" : "partial", started_at: now.toISOString(), resolved_at: null });
  if (!bad && open) open.resolved_at = now.toISOString();
}
const keep = incidents.filter((i) => !i.resolved_at || (now - new Date(i.resolved_at)) / 864e5 <= 90);

const worst = results.some((r) => r.state === "down") ? "down" : results.some((r) => r.state === "partial") ? "partial" : results.some((r) => r.state === "degraded") ? "degraded" : "up";
await writeFile(new URL("../data/summary.json", import.meta.url), JSON.stringify({ checked_at: now.toISOString(), overall: worst, components: results, services: (health.body?.checks ?? []).map(({ id, state, ms }) => ({ id, state, ms })) }, null, 1) + "\n");
await writeFile(new URL("../data/history.json", import.meta.url), JSON.stringify(history) + "\n");
await writeFile(new URL("../data/incidents.json", import.meta.url), JSON.stringify(keep, null, 1) + "\n");
console.log(worst, results.map((r) => `${r.id}:${r.state}`).join(" "));

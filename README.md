# System status

Public status page with live checks and 90 days of uptime history.

- `index.html`, `status.css`, `status.js`: the page (static, no build step).
- `config.json`: brand, links and the components shown on the page.
- `scripts/check.mjs`: runs every 10 minutes in GitHub Actions (`.github/workflows/check.yml`). It reads the app's `/api/health` endpoint and the website, then updates `data/summary.json`, `data/history.json` and `data/incidents.json`.
- Hosted on GitHub Pages from the `main` branch.

To add a component, add it to `config.json` with either a `url` to check or the `checks` it is made of (ids from `/api/health`).

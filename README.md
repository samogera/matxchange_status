# MatXchange status

Public status page: https://matxchange.co.ke/status (backup that works even if the domain is down: https://matxchangestatus.vercel.app)

Checks run on GitHub and the page is hosted on Vercel, so it stays up and keeps reporting when matxchange.co.ke, Vercel or Supabase are down.

- **Checks:** every 5 minutes from GitHub's servers (`scripts/check.mjs`, run by `.github/workflows/check.yml`). Each service is checked directly, not through the website. A failed check is retried once after 20 seconds before it counts.
- **Incidents:** opened automatically when a service fails and closed when it recovers.
- **Pages:** `index.html` (current status, 90 days of uptime, response times, past incidents) and `history.html` (incidents by month and a monthly uptime calendar per service).
- **Feed:** `feed.xml` (Atom) for anyone who wants updates in a feed reader or Slack.

## Post an update during an incident

Edit `data/incidents.json` on GitHub and add an entry at the top. Leave out `"auto"`, so the checker never changes it:

```json
{
  "id": "payouts-2026-12-04",
  "title": "Delayed payouts to collectors",
  "impact": "minor",
  "components": ["paystack"],
  "status": "identified",
  "started_at": "2026-12-04T07:00:00Z",
  "resolved_at": null,
  "updates": [
    { "at": "2026-12-04T07:20:00Z", "status": "identified", "body": "Payouts are taking up to an hour. Money is safe and every payout will arrive." }
  ]
}
```

- `impact`: `minor`, `major`, `critical` or `maintenance`.
- `status`: `investigating`, `identified`, `monitoring` or `resolved`.
- Newest update first. To close it, add a `resolved` update and set `resolved_at`.
- Times are UTC (EAT minus 3 hours). The page shows them in EAT.

You can also add a note to an automatic incident by adding to its `updates`.

## Change what is checked

`config.json` lists the checks (`probes`) and the services shown on the page (`components`). The Supabase key in it is the public publishable key, the same one the website uses in every visitor's browser.

# Blue Line

Training and food tracker PWA. Plain HTML, CSS and JavaScript, no build step.

- `app.js`: app and starting goals (`seed()`), weekly challenges (`CHALLENGES`)
- `quick.js`: works out whether what you typed is food, a plan or a to-do
- `gym.js`: workout logger, routines, rest timer, history
- `strong.js`: reads and writes Strong's CSV layout
- `coach.js`: rules for today's call (the AI explains it, never overrides it)
- `sw.js`: offline cache
- `garmin-sync/`: Cloudflare Worker that holds your Garmin key (as a secret) and returns your runs and recovery data, and runs the AI coach on Workers AI. Also sends the morning message (`morning.js`, `push.js`), using the same `coach.js` rules. Deployed by the root `wrangler.jsonc`

Run locally: `python -m http.server`, then open http://localhost:8000

Deploy on GitHub Pages: put these files at the root of a repo, then Settings > Pages > Deploy from a branch > main, / (root).

Your data stays on your phone, with automatic backups (and your calendar link) in your own Cloudflare account, behind your sync code. Never commit backups, calendar links or API keys.

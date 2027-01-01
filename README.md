# Blue Line

Goal tracker PWA. Plain HTML, CSS and JavaScript, no build step.

- `app.js`: app and starting goals (`seed()`), weekly challenges (`CHALLENGES`)
- `strong.js`: Strong CSV parser
- `sw.js`: offline cache
- `garmin-sync/`: Cloudflare Worker that holds your Garmin key (as a secret) and returns your runs to the app

Run locally: `python -m http.server`, then open http://localhost:8000

Deploy on GitHub Pages: put these files at the root of a repo, then Settings > Pages > Deploy from a branch > main, / (root).

Your data stays in the browser's storage on your phone. Never commit backups or API keys.

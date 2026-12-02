# Cloudflare Worker backend update

This adds the `/api/analyze` endpoint to the existing Viral Growth AI dashboard.

## GitHub repository structure required

- `wrangler.jsonc` (repository root)
- `worker.js` (repository root)
- `public/index.html` (move your existing dashboard `index.html` here)

If your current `index.html` is in the repository root, use GitHub's file editor to move/rename it to `public/index.html`, or upload it again into the `public` folder. The existing root copy can be deleted after confirming deployment.

## Cloudflare secret
In the Cloudflare Worker dashboard, open `viral-growth-ai` > Settings > Variables and Secrets > Add.
- Type: Secret
- Name: `YOUTUBE_API_KEY`
- Value: paste your Google API key
Save and redeploy.

The worker reads the key only on the server. Do not put the key in index.html or commit it to GitHub.

## Current functionality
This endpoint reads public channel statistics and recent public uploads for your channel and up to five competitors. Private analytics and AI-generated language-model recommendations are separate next steps. Competitor private CTR, retention, revenue and traffic sources are not public.

VIRAL GROWTH AI — COMPLETE REPLACEMENT PACKAGE
================================================

Included:
- worker.js
- public/index.html

IMPORTANT
This is a replacement build for your existing Cloudflare Worker + static assets project.
Keep your existing Cloudflare project, domain, GitHub repository, KV namespace and secrets.
Do not create a new project or delete your current project.

DEPLOY
1. Back up your current worker.js and public/index.html.
2. Replace the repository's worker.js with this package's worker.js.
3. Replace public/index.html with this package's public/index.html.
4. Commit/push the two replacement files and let your existing Cloudflare deployment run.
5. Keep your existing Wrangler/static-assets configuration and OAUTH_KV KV binding.
6. Keep these Cloudflare Worker secrets/variables:
   GOOGLE_CLIENT_ID
   GOOGLE_CLIENT_SECRET
   TOKEN_ENCRYPTION_KEY
   OWNER_EMAIL
   GEMINI_API_KEY
   YOUTUBE_API_KEY
7. In Cloudflare Worker Settings > Variables, set the non-secret variable GEMINI_MODEL to gemini-3.8-flash. If GEMINI_MODEL already exists with gemini-2.0-flash, replace its value. If it does not exist, the new worker defaults to gemini-3.8-flash.
8. In Google Cloud Console, make sure YouTube Data API v3 is enabled and your OAuth consent/scope configuration permits the scopes requested below.
9. Open https://viral-growth-ai.kidz411.workers.dev/auth/google and reconnect the same Google account. Approve the new permissions.

OAUTH CALLBACK
https://viral-growth-ai.kidz411.workers.dev/auth/google/callback

NEW OAUTH SCOPES
- openid
- email
- profile
- https://www.googleapis.com/auth/youtube
- https://www.googleapis.com/auth/youtube.upload
- https://www.googleapis.com/auth/youtube.readonly
- https://www.googleapis.com/auth/yt-analytics.readonly

RECONNECT IS REQUIRED
Your existing saved refresh token may have read-only permissions. Deploy this worker, then reconnect and approve the new permissions before trying video edits or uploads. Do not share API keys or secrets with anyone.

FEATURES IN THIS BUILD
- Existing owner-only Google OAuth/session flow and encrypted token storage
- Connected channel details and statistics
- Channel description, country and keyword editing (subject to YouTube API support)
- Video library
- Edit video title, description, tags and privacy status
- Upload video to YouTube
- Upload custom JPEG/PNG thumbnail
- AI video concept, hook, script, six scene prompts, titles, description, tags and thumbnail prompt
- Keyword autocomplete and YouTube search sample
- Recent high-view public video finder
- Gemini growth coach using channel context
- Basic public-data channel audit

IMPORTANT LIMITATIONS
- YouTube Create is a separate app. There is no public YouTube Create API that lets this website generate and render clips inside itself. The AI Video Maker here creates prompts and production plans. Use YouTube Create or another editor to make the actual video.
- The YouTube Data API does not expose every YouTube Studio setting. Some channel branding, audience, monetization, comments, playlists and advanced settings may still need YouTube Studio.
- Private impressions, CTR, retention, revenue and traffic-source analytics are not included in this build.
- Keyword suggestions are autocomplete ideas. The YouTube API does not provide exact keyword search-volume figures here.
- Viral Finder lists public recent high-view results; it cannot guarantee virality.
- Direct upload passes the video through a Cloudflare Worker. Worker request/body limits and execution limits apply. For large videos, use YouTube Studio's upload page instead. If an upload fails due to size, this is a platform limit, not a YouTube channel problem.
- Custom thumbnail uploads require the channel to be eligible under YouTube's rules and image requirements.
- YouTube API quota applies. Search requests consume quota; avoid repeatedly running large searches.
- All edits are sent to YouTube only after you press the relevant Save/Upload button. Review changes in YouTube Studio after completion.

SECURITY
- API keys and OAuth secrets belong only in Cloudflare Worker secrets.
- Never paste secrets into public GitHub files or the website frontend.
- This build uses the same AES-GCM encrypted owner record format as the earlier worker. Keep TOKEN_ENCRYPTION_KEY unchanged; changing it makes the saved encrypted token unreadable.
- Do not remove the OAUTH_KV binding or delete its existing data.

TROUBLESHOOTING
- "Connect your authorized YouTube account first": reconnect at /auth/google.
- "insufficientPermissions" / 403: remove the app's access in Google Account permissions, reconnect, and approve the requested scopes. Also check YouTube Data API v3 is enabled.
- "quotaExceeded": wait for quota reset or review Google Cloud API quota.
- Gemini errors: check GEMINI_API_KEY and set GEMINI_MODEL to gemini-3.8-flash. This build uses Google's Interactions API at /v1beta/interactions.
- Upload errors for large files: use YouTube Studio directly.
- If the website assets do not load, preserve your current Cloudflare assets binding/configuration and ensure public/index.html is deployed as the root asset.

This package does not deploy itself or modify your GitHub/Cloudflare account. You control the replacement and deployment.


AI VIDEO MAKER TIMEOUT FIX
The AI Video Maker now starts Gemini 3.8 Flash using the Interactions API background mode. The website checks the job status and displays the result when it is complete, instead of keeping one Cloudflare request open until generation finishes. Keep the existing GEMINI_API_KEY and set GEMINI_MODEL to gemini-3.8-flash (or leave it unset; the worker defaults to that model).

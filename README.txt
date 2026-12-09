VIRAL GROWTH AI — CHANNEL STUDIO + COMPETITOR RESEARCH BUILD
============================================================

WHAT IS INCLUDED
----------------
- Responsive light-theme web dashboard for phones and desktop.
- Google / YouTube OAuth connection using the existing OAUTH_KV session/token storage.
- Channel overview: subscriber count, total views, video count, channel identity and uploads.
- Channel Studio: edit channel description, country, keywords and channel-level audience designation; upload a channel banner.
- Video Library: view the connected channel's recent uploads.
- Video SEO: edit title, description, tags, visibility and the individual video's Made for Kids designation; upload a custom thumbnail where the channel is eligible.
- AI channel recommendations and video SEO recommendations.
- Keyword Research: YouTube autocomplete suggestions and a limited public search sample. Exact keyword search volume is not exposed by this API.
- Viral Finder: recent high-view public videos around a search topic. High views do not prove future virality.
- Competitor Research: find up to 10 channels by niche and market, compare public subscriber/view/video counts, sample recent uploads, and request an AI strategy summary.
- AI Growth Coach: asks Cloudflare Workers AI for short, practical recommendations using channel context.
- AI Video Maker: produces a concept, hook, five title ideas, script, six connected scene prompts of approximately 10 seconds each, description, tags, thumbnail prompt and production notes.
- YouTube AI Playground handoff: copies the prompt and opens YouTube. You must paste the prompt into AI Playground yourself.
- Upload Video: choose the completed video file downloaded from YouTube AI Playground, review metadata/audience/visibility, then upload it to the connected channel.

AI PROVIDER
-----------
- AI text features use Cloudflare Workers AI model @cf/zai-org/glm-4.7-flash.
- No Gemini key or OpenAI API key is used by this build.
- wrangler.jsonc declares the Workers AI binding named AI.
- Cloudflare Workers AI has usage limits and may return quota/capacity errors. It is not unlimited. Availability and allowances are controlled by Cloudflare and can change.

IMPORTANT VIDEO WORKFLOW LIMITS
-------------------------------
- This app generates prompts, scripts and metadata. It does not generate the actual moving video clips itself.
- YouTube does not expose a public API or supported deep link for an external website to prefill/control its AI Playground prompt field. Viral Growth AI copies the prompt and opens YouTube; paste it into AI Playground > Create video > Describe your idea.
- Create the clips in YouTube AI Playground, assemble/save the finished video there, download the finished video to your phone/computer, return to Viral Growth AI, select that file, and press Upload to YouTube.
- Actual clip length and AI Playground availability are controlled by YouTube and may vary by account, country and feature rollout.
- Uploads in this interface are limited to 45 MB to reduce Cloudflare Worker request/body failures. Use YouTube Studio for larger files. The upload path and API quota/channel restrictions still apply.

CHANNEL SETTINGS AND YOUTUBE LIMITS
-----------------------------------
- The app can update supported channel branding fields: description, country and keywords; it can set the channel-level self-declared Made for Kids status and upload a channel banner.
- YouTube does not allow this app to change the channel profile picture through the supported Data API. Channel name/handle and some advanced settings must be changed in YouTube Studio.
- The app includes channel-level and individual-video audience controls. Select Made for Kids only when the channel/video is actually directed to children. A channel-level setting does not override the need to classify child-directed individual videos accurately.
- YouTube's public API does not reveal competitor private impressions, click-through rate, audience retention, revenue or traffic sources. Competitor analysis uses public statistics and a bounded sample of recent public uploads.
- Public channel search, keyword research, video search, uploads and thumbnail changes consume YouTube API quota. Custom thumbnails depend on YouTube channel eligibility.
- Scores and recommendations are diagnostics, not official YouTube ranking scores. No feature can guarantee views, virality or monetization.

FILES
-----
- worker.js
- public/index.html
- wrangler.jsonc

DEPLOYMENT — KEEP YOUR EXISTING PROJECT
---------------------------------------
1. Back up your current GitHub/Cloudflare project files.
2. Replace worker.js with the worker.js from this package.
3. Replace public/index.html with the public/index.html from this package.
4. Keep your existing wrangler.jsonc settings. Ensure it contains an AI binding named AI, as shown in the included wrangler.jsonc. Do not remove the assets binding, OAUTH_KV binding, or other existing settings.
5. Commit/push the replacement files to your existing GitHub repository and allow the existing Cloudflare deployment to finish.
6. In Cloudflare Worker settings, confirm the Workers AI binding variable name is AI and the existing KV binding name is OAUTH_KV.
7. Confirm all existing secrets below remain configured.
8. Open the deployed website, reconnect Google/YouTube, and approve the requested scopes. Reconnection is important so Google grants the upload/edit permissions requested by this build.
9. Test the channel dashboard, AI Coach, competitor search and a private test upload before publishing publicly.

KEEP THESE EXISTING SECRETS / BINDINGS
--------------------------------------
Secrets:
- GOOGLE_CLIENT_ID
- GOOGLE_CLIENT_SECRET
- TOKEN_ENCRYPTION_KEY
- OWNER_EMAIL
- YOUTUBE_API_KEY

Binding:
- OAUTH_KV (keep the existing namespace and data)
- AI (Workers AI binding; variable name exactly AI)

GEMINI_API_KEY is no longer used. You may leave it in Cloudflare; it is ignored. Do not remove or change TOKEN_ENCRYPTION_KEY or OAUTH_KV. Changing TOKEN_ENCRYPTION_KEY makes existing encrypted Google token data unreadable.

TESTING STATUS FOR THIS PACKAGE
-------------------------------
- Worker JavaScript syntax check: passed.
- Frontend JavaScript syntax check: passed.
- Frontend static checks for missing DOM IDs, undefined inline handlers, and navigation/page mismatches: passed.
- Simulated backend tests for competitor research, AI Growth Coach, channel description/keywords/country/audience updates, channel banner update flow and health route: passed.
- These are local/simulated tests. This package has not been deployed to your Cloudflare account and has not been live-tested against your Google/YouTube account or your actual Workers AI allowance.

TROUBLESHOOTING
---------------
- If AI reports a missing binding, open Cloudflare Worker Settings > Bindings and add Workers AI with variable name AI.
- If AI reports quota, neurons or capacity errors, wait for the allowance to reset or check Cloudflare Workers AI usage.
- If Google reports insufficientPermissions, reconnect the account and approve the requested permissions.
- If channel/banner updates fail, verify the Google account owns the channel and has permission to manage it. Banner must be JPG/PNG, 16:9, at least 2048 x 1152 px and no larger than 6 MB.
- If YouTube upload fails, check OAuth permissions and upload file size. For files larger than 45 MB, use YouTube Studio.
- If competitor search fails, check YOUTUBE_API_KEY, YouTube Data API activation and daily quota in Google Cloud Console.

SECURITY
--------
- Never put API keys or OAuth secrets in public GitHub files or frontend JavaScript.
- Keep all secrets in Cloudflare Worker secrets.
- Do not delete OAUTH_KV or its existing data.

This package does not deploy itself or change your Cloudflare account. Deploy it to your existing project; do not create a new Worker or delete existing data.


VIRAL GROWTH AUTOPILOT — MOTION ENGINE ADDITION
- New Autopilot page: public competitor research, AI strategy/production pack, title/description/tags, browser-rendered motion video, generated thumbnail, best-time estimate, and YouTube upload/scheduling.
- Motion rendering is local in the browser using Canvas + MediaRecorder + Web Audio. It creates animated motion-graphics videos (WebM where supported), not cinematic AI-generated footage. No paid video API is used.
- Keep the browser tab open and the device awake during rendering. This is not unattended cloud rendering.
- The best-time estimate groups your upload history by Pakistan-local weekday/hour and average public views per day. It is a heuristic, not the private YouTube Studio viewer-online heatmap.
- Scheduling uploads the video as private and sets YouTube status.publishAt. YouTube handles the scheduled publication after upload.
- Worker upload size remains capped at 45 MB. If the file exceeds that limit, render at 540p or shorten the video, or upload via YouTube Studio.
- Free service note: Cloudflare Workers AI and YouTube APIs are subject to their respective free quotas/limits. No third-party paid inference service is configured.
- No cron-based autonomous rendering is possible in this build because the motion engine executes on the user's browser/device.

See INSTALL.txt in this package for replacement and deployment instructions. The Autopilot motion renderer creates browser-rendered motion graphics (not cinematic text-to-video); the browser must remain open while rendering. Scheduled publication uses YouTube status.publishAt and uploads the video as private first. The estimated best time is based on the channel's own upload history, not YouTube Studio's private audience-online heatmap.

VIRAL GROWTH AI — CLOUDFLARE WORKERS AI BUILD
================================================

AI PROVIDER
- Gemini and OpenAI API calls have been removed.
- AI text features use Cloudflare Workers AI model @cf/zai-org/glm-4.7-flash.
- No separate AI API key or paid AI provider key is required.
- Cloudflare Free includes a shared daily Workers AI allowance (currently 10,000 Neurons/day). It is limited, not unlimited; requests may stop after the allowance is used or during capacity limits. Check Cloudflare AI usage for current account limits.


AI VIDEO MAKER WORKFLOW (UPDATED)
- AI Video Maker now displays editable fields for the concept, hook, title ideas, full script, scene prompts, YouTube description, tags, thumbnail prompt and production notes.
- The display decodes HTML-escaped JSON characters such as &#91; and &#93; before showing the content.
- Create Video copies the edited production pack and attempts to open YouTube Create on Android. If the app is not installed or the device cannot open it, the Google Play page is opened.
- Prepare YouTube Upload transfers the edited first title, description and tags into this website's Upload Video page. You still need to choose the finished video file and press Upload.
- YouTube Create has no public API for this website to automatically fill its editor. The prompts are copied to the clipboard, but the creator may still need to paste them into YouTube Create manually. This website generates scripts and prompts; it does not render video clips. Availability of YouTube Create and its features depends on device and country.

FILES
- worker.js
- public/index.html
- wrangler.jsonc (adds the AI binding)

DEPLOY
1. Back up your current files.
2. Replace worker.js and public/index.html with the files in this package.
3. Replace wrangler.jsonc with the included file, or add this exact binding to your existing Wrangler configuration: { "ai": { "binding": "AI" } }. Keep all your existing settings too.
4. Commit/push the replacement files and let your existing Cloudflare deployment run.
5. In Cloudflare, verify the Worker has an AI binding named AI. With Wrangler, the included config declares it.
6. Keep your existing OAUTH_KV binding and all Google OAuth / YouTube secrets unchanged.

KEEP THESE EXISTING SECRETS / VARIABLES
- GOOGLE_CLIENT_ID
- GOOGLE_CLIENT_SECRET
- TOKEN_ENCRYPTION_KEY
- OWNER_EMAIL
- YOUTUBE_API_KEY

REMOVE / NO LONGER REQUIRED
- GEMINI_API_KEY and GEMINI_MODEL are no longer used by this build. You may leave them in Cloudflare; they are ignored. Do not remove or change TOKEN_ENCRYPTION_KEY or OAUTH_KV.

IMPORTANT LIMITATIONS
- Free Workers AI usage is capped by Cloudflare's published daily allowance and model availability. It is not unlimited or guaranteed to remain free forever.
- AI Video Maker generates concepts, scripts, scene prompts and metadata. It does not render video clips. Use YouTube Create or another video editor for actual video production.
- YouTube Data API does not expose every YouTube Studio setting or private analytics such as CTR, impressions, retention and revenue.
- Keyword suggestions are autocomplete ideas; exact search volume is not provided. Viral Finder shows public high-view videos and cannot guarantee virality.
- Direct upload passes video files through a Cloudflare Worker; platform request/body limits apply. Use YouTube Studio for large files.
- YouTube API quota applies. Custom thumbnail uploads depend on channel eligibility.
- All edits are sent to YouTube only after you press the relevant Save/Upload button.

SECURITY
- Never paste API keys or OAuth secrets into public GitHub files or the website frontend.
- Keep TOKEN_ENCRYPTION_KEY unchanged. Changing it makes the existing encrypted Google token unreadable.
- Do not delete OAUTH_KV or its existing data.

TROUBLESHOOTING
- If AI says the binding is missing, check Cloudflare Worker Settings > Bindings and add Workers AI binding with variable name AI.
- If AI reports quota/Neuron exhaustion, wait for the daily reset or review Cloudflare Workers AI usage.
- If YouTube reports insufficientPermissions, reconnect Google and approve the requested scopes.
- If upload fails for a large file, use YouTube Studio directly.

This package does not deploy itself or change your Cloudflare account. Deploy it to your existing project; do not create a new Worker or delete existing data.

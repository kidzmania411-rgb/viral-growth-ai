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
- Create Video opens the built-in browser editor. Add scene images in story order, optional narration audio and optional background music. Captions can be edited before rendering.
- The editor assembles those assets into a WebM video in the browser using Canvas and MediaRecorder. Rendering uses the device's processing power; keep the page open until it finishes.
- The finished video created in YouTube AI Playground can be previewed, downloaded and attached directly to this website's YouTube upload page. The AI-generated title, description and tags are transferred from the editable production pack. Review visibility and press Upload to YouTube to publish.
- This built-in editor assembles still images, captions and audio. It does not generate AI moving clips or AI narration. Users must provide scene images and audio files. It does not include advanced timeline editing, keyframe animation or professional transitions.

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
- AI Video Maker generates concepts, scripts, scene prompts and metadata. The built-in editor assembles user-provided still images, captions and audio into WebM; it does not generate AI moving clips or AI voice.
- The built-in renderer relies on browser Canvas/MediaRecorder support and device resources. Long videos or large image/audio files may fail or run slowly on phones.
- Uploads are sent through the Cloudflare Worker. This package limits uploads to 45 MB in the page to reduce failures; larger videos should be uploaded through YouTube Studio. YouTube API quota and channel upload restrictions apply.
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
- If rendering fails, try fewer images, shorter duration or the latest Chrome browser.
- If upload fails, confirm that Google was reconnected with YouTube upload permission. Files above 45 MB should be uploaded through YouTube Studio.

This package does not deploy itself or change your Cloudflare account. Deploy it to your existing project; do not create a new Worker or delete existing data.
\n\nYOUTUBE AI PLAYGROUND HANDOFF\nThe Create with YouTube AI button copies the generated main prompt and opens YouTube. It cannot automatically type into YouTube's AI Playground because YouTube does not expose a public prompt-prefill API/deep link. Paste the copied prompt into AI Playground > Create video > Describe your idea. Individual scene prompts can be copied separately. After creating and saving your video, return to Viral Growth AI, choose the video file on Upload Video, review metadata and press Upload to YouTube.\n

LATEST UPDATE NOTES
- The dashboard now uses a light theme and responsive layout.
- Channel Studio previews the channel avatar and banner URL when YouTube returns them, and offers an AI channel audit with prioritized recommendations.
- Video SEO now includes an AI audit for the selected video's title, description, tags, thumbnail concept and retention suggestions. Recommendations are advisory; apply changes by editing fields and pressing Save.
- AI Growth Coach output handling is more robust, including object/string responses and HTML-entity decoding for AI-generated JSON.
- New video plans target general audiences and adults by default and request six connected approximately 10-second scene prompts. The actual duration supported by YouTube AI Playground is controlled by YouTube.
- Audience preference in this app is a content-strategy setting only. The channel-level Made for Kids setting must be changed by the owner in YouTube Studio. Videos genuinely directed to children must still be classified accurately.
- YouTube Data API does not provide a supported method for changing a channel profile picture. Some channel branding and audience controls must be completed in YouTube Studio. The app can preview existing avatar/banner information and link to Studio.
- AI recommendations use available public channel/video information. Private CTR, impressions, retention and revenue require Analytics access and are not fabricated. No tool can guarantee virality or monetization.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // GOOGLE OAUTH: START SIGN-IN
    if (url.pathname === "/auth/google" && request.method === "GET") {
      try {
        if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.OAUTH_KV) {
          return json({ error: "Google OAuth configuration is missing." }, 503);
        }
        const state = randomToken();
        await env.OAUTH_KV.put("oauth_state:" + state, "valid", { expirationTtl: 600 });
        const params = new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID,
          redirect_uri: url.origin + "/auth/google/callback",
          response_type: "code",
          scope: "openid email profile https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly",
          access_type: "offline",
          prompt: "consent",
          include_granted_scopes: "true",
          state
        });
        return Response.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params.toString(), 302);
      } catch (error) {
        return json({ error: error.message }, 500);
      }
    }

    // GOOGLE OAUTH: CALLBACK
    if (url.pathname === "/auth/google/callback" && request.method === "GET") {
      try {
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        const oauthError = url.searchParams.get("error");
        if (oauthError) return json({ error: "Google sign-in was cancelled or denied: " + oauthError }, 400);
        if (!code || !state) return json({ error: "Google callback is missing required information." }, 400);

        const savedState = await env.OAUTH_KV.get("oauth_state:" + state);
        if (!savedState) return json({ error: "Sign-in expired or invalid. Please try again." }, 400);
        await env.OAUTH_KV.delete("oauth_state:" + state);

        const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code,
            client_id: env.GOOGLE_CLIENT_ID,
            client_secret: env.GOOGLE_CLIENT_SECRET,
            redirect_uri: url.origin + "/auth/google/callback",
            grant_type: "authorization_code"
          })
        });
        const tokens = await tokenResponse.json();
        if (!tokenResponse.ok || !tokens.access_token) {
          return json({ error: "Google token exchange failed.", details: tokens.error_description || tokens.error || "Unknown error" }, 400);
        }

        const userResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
          headers: { Authorization: "Bearer " + tokens.access_token }
        });
        const user = await userResponse.json();
        if (!userResponse.ok || !user.email || user.email_verified !== true) {
          return json({ error: "Could not verify your Google account." }, 401);
        }
        if (user.email.toLowerCase() !== String(env.OWNER_EMAIL || "").toLowerCase()) {
          return json({ error: "This Google account is not the authorized owner account." }, 403);
        }

        const channelResponse = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", {
          headers: { Authorization: "Bearer " + tokens.access_token }
        });
        const channelData = await channelResponse.json();
        if (!channelResponse.ok || !channelData.items?.length) {
          return json({ error: "No YouTube channel was found for this Google account.", details: channelData.error?.message || "" }, 404);
        }
        const channel = channelData.items[0];

        let refreshToken = tokens.refresh_token;
        if (!refreshToken) {
          const oldOwnerData = await env.OAUTH_KV.get("owner:google");
          if (oldOwnerData) {
            const oldOwner = await decryptJson(env, oldOwnerData);
            refreshToken = oldOwner.refreshToken;
          }
        }
        if (!refreshToken) {
          return json({ error: "Google did not provide a refresh token. Remove this app's access from your Google Account and connect again." }, 400);
        }

        const ownerRecord = {
          email: user.email,
          channelId: channel.id,
          channelTitle: channel.snippet?.title || "YouTube channel",
          refreshToken,
          createdAt: new Date().toISOString()
        };
        await env.OAUTH_KV.put("owner:google", await encryptJson(env, ownerRecord));

        const sessionId = randomToken();
        await env.OAUTH_KV.put("session:" + sessionId, JSON.stringify({ email: user.email }), { expirationTtl: 2592000 });
        return new Response(null, {
          status: 302,
          headers: {
            "Location": url.origin + "/",
            "Set-Cookie": "vga_session=" + sessionId + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000"
          }
        });
      } catch (error) {
        return json({ error: error.message || "Google sign-in failed." }, 500);
      }
    }

    // CHECK WHETHER THE OWNER IS CONNECTED
    if (url.pathname === "/api/me" && request.method === "GET") {
      try {
        const session = await getOwnerSession(request, env);
        if (!session) return json({ connected: false });
        const owner = await getOwnerRecord(env);
        if (!owner) return json({ connected: false });
        return json({
          connected: true,
          email: owner.email,
          channelId: owner.channelId,
          channelTitle: owner.channelTitle
        });
      } catch (error) {
        return json({ connected: false, error: error.message }, 500);
      }
    }

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({
        ok: true,
        youtubeKeyConfigured: Boolean(env.YOUTUBE_API_KEY),
        geminiKeyConfigured: Boolean(env.GEMINI_API_KEY),
        googleOAuthConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.OAUTH_KV && env.TOKEN_ENCRYPTION_KEY && env.OWNER_EMAIL)
      });
    }

    if (url.pathname === "/api/analyze" && request.method === "POST") {
      try {
        if (!env.YOUTUBE_API_KEY) return json({ error: "YOUTUBE_API_KEY is missing from this Worker." }, 503);
        if (!env.GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY is missing from this Worker." }, 503);

        const body = await request.json();
        const channelInput = String(body.channel || "").trim();
        const competitorInputs = Array.isArray(body.competitors) ? body.competitors.map(String).slice(0, 5) : [];
        const maxVideos = Math.min(Math.max(Number(body.maxVideos) || 50, 1), 100);
        if (!channelInput) return json({ error: "Enter a YouTube channel URL or @handle." }, 400);

        const channel = await getChannel(channelInput, env.YOUTUBE_API_KEY);
        const ownVideos = await getUploads(channel, env.YOUTUBE_API_KEY, maxVideos);

        const competitors = [];
        for (const input of competitorInputs) {
          try {
            const c = await getChannel(input, env.YOUTUBE_API_KEY);
            if (c.id === channel.id || competitors.some(x => x.channelId === c.id)) continue;
            const videos = await getUploads(c, env.YOUTUBE_API_KEY, 12);
            competitors.push(makeCompetitorReport(c, videos, input));
          } catch (e) {
            competitors.push({ input, error: e.message });
          }
        }

        if (competitors.filter(x => !x.error).length < 3) {
          const terms = buildDiscoveryTerms(channel);
          for (const term of terms.slice(0, 2)) {
            if (competitors.filter(x => !x.error).length >= 3) break;
            try {
              const found = await discoverChannels(term, env.YOUTUBE_API_KEY, channel.id);
              for (const c of found) {
                if (competitors.filter(x => !x.error).length >= 3) break;
                if (competitors.some(x => x.channelId === c.id)) continue;
                try {
                  const videos = await getUploads(c, env.YOUTUBE_API_KEY, 8);
                  competitors.push(makeCompetitorReport(c, videos, "Auto-discovered"));
                } catch (_) {}
              }
            } catch (_) {}
          }
        }

        const localChannelAudit = scoreChannelMetadata(channel);
        const localVideoAudits = ownVideos.map(scoreVideoMetadata);
        const successfulCompetitors = competitors.filter(x => !x.error);

        const ai = await getGeminiAnalysis(env.GEMINI_API_KEY, {
          channel: {
            title: channel.snippet?.title || "",
            description: channel.snippet?.description || "",
            customUrl: channel.snippet?.customUrl || "",
            country: channel.snippet?.country || "",
            keywords: channel.brandingSettings?.channel?.keywords || "",
            subscriberCount: Number(channel.statistics?.subscriberCount || 0),
            totalViews: Number(channel.statistics?.viewCount || 0),
            videoCount: Number(channel.statistics?.videoCount || 0)
          },
          channelMetadataAudit: localChannelAudit,
          videos: ownVideos.map((v, i) => ({
            id: v.id,
            title: v.snippet?.title || "",
            description: v.snippet?.description || "",
            tags: v.snippet?.tags || [],
            categoryId: v.snippet?.categoryId || "",
            publishedAt: v.snippet?.publishedAt || "",
            duration: v.contentDetails?.duration || "",
            views: Number(v.statistics?.viewCount || 0),
            likes: Number(v.statistics?.likeCount || 0),
            comments: Number(v.statistics?.commentCount || 0),
            thumbnailUrl: bestThumbnail(v),
            metadataAudit: localVideoAudits[i]
          })),
          competitors: successfulCompetitors.map(c => ({
            title: c.title,
            description: c.description,
            subscriberCount: c.subscriberCount,
            videos: c.videos
          }))
        });

        const auditedVideos = ownVideos.map((v, i) => {
          const aiVideo = (ai.videoAudits || []).find(x => x.videoId === v.id) || {};
          return {
            videoId: v.id,
            title: v.snippet?.title || "",
            description: v.snippet?.description || "",
            tags: v.snippet?.tags || [],
            thumbnailUrl: bestThumbnail(v),
            publishedAt: v.snippet?.publishedAt || "",
            views: Number(v.statistics?.viewCount || 0),
            seoScore: aiVideo.seoScore ?? localVideoAudits[i].score,
            issues: aiVideo.issues || localVideoAudits[i].issues,
            suggestedTitles: aiVideo.suggestedTitles || [],
            suggestedDescription: aiVideo.suggestedDescription || "",
            suggestedTags: aiVideo.suggestedTags || [],
            thumbnailAdvice: aiVideo.thumbnailAdvice || "Use one clear subject, strong contrast and a visual idea that accurately represents the video.",
            priority: aiVideo.priority || "Review"
          };
        });

        return json({
          success: true,
          analysisType: "public-data SEO audit with Gemini recommendations",
          channelTitle: channel.snippet?.title || "",
          channelId: channel.id,
          channelUrl: `https://www.youtube.com/channel/${channel.id}`,
          subscriberCount: Number(channel.statistics?.subscriberCount || 0),
          viewCount: Number(channel.statistics?.viewCount || 0),
          totalPublicVideos: Number(channel.statistics?.videoCount || 0),
          videosReviewed: ownVideos.length,
          videoLimit: maxVideos,
          moreVideosAvailable: ownVideos.length < Number(channel.statistics?.videoCount || 0),
          channelSeoScore: ai.channelSeoScore ?? localChannelAudit.score,
          channelAudit: { ...localChannelAudit, aiRecommendations: ai.channelRecommendations || [] },
          videos: auditedVideos,
          competitors,
          competitorsReviewed: successfulCompetitors.length,
          competitorStrategy: ai.competitorStrategy || [],
          contentGaps: ai.contentGaps || [],
          findings: ai.findings || [],
          experiments: ai.experiments || [],
          seoStrategy: ai.seoStrategy || [],
          actionPlan7Days: ai.actionPlan7Days || [],
          actionPlan30Days: ai.actionPlan30Days || [],
          limitations: [
            "This audit checks public channel and video metadata. It cannot see private impressions, click-through rate, audience retention, traffic sources or revenue.",
            "A metadata SEO score is a diagnostic checklist, not YouTube's ranking score or a guarantee of search placement.",
            "Competitor tags and private analytics are not available through public channel data."
          ],
          aiModel: "gemini-3.5-flash-lite"
        });
      } catch (e) {
        return json({ error: e.message || "Could not analyze this channel." }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  }
};

// OAUTH / SECURITY HELPERS
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function base64ToBytes(value) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
async function getEncryptionKey(env) {
  const hex = env.TOKEN_ENCRYPTION_KEY;
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error("Invalid TOKEN_ENCRYPTION_KEY configuration. It must be 64 hexadecimal characters.");
  const bytes = new Uint8Array(hex.match(/.{2}/g).map(x => parseInt(x, 16)));
  return crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptJson(env, data) {
  const key = await getEncryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  const combined = new Uint8Array(iv.length + encrypted.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(encrypted), iv.length);
  return bytesToBase64(combined);
}
async function decryptJson(env, value) {
  const key = await getEncryptionKey(env);
  const combined = base64ToBytes(value);
  if (combined.length <= 12) throw new Error("Stored encrypted account data is invalid.");
  const iv = combined.slice(0, 12);
  const encrypted = combined.slice(12);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, encrypted);
  return JSON.parse(new TextDecoder().decode(decrypted));
}
function getCookie(request, name) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(new RegExp("(?:^|;\\s*)" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"));
  return match ? decodeURIComponent(match[1]) : "";
}
async function getOwnerSession(request, env) {
  if (!env.OAUTH_KV) return null;
  const id = getCookie(request, "vga_session");
  if (!id) return null;
  const stored = await env.OAUTH_KV.get("session:" + id);
  if (!stored) return null;
  try { return JSON.parse(stored); } catch (_) { return null; }
}
async function getOwnerRecord(env) {
  if (!env.OAUTH_KV) return null;
  const stored = await env.OAUTH_KV.get("owner:google");
  if (!stored) return null;
  return decryptJson(env, stored);
}

// YOUTUBE PUBLIC-DATA HELPERS
async function getChannel(input, key) {
  const s = String(input).trim();
  let params;
  const id = s.match(/youtube\.com\/channel\/(UC[\w-]+)/i);
  const handle = s.match(/(?:youtube\.com\/@|^@)([\w.-]+)/i);
  const custom = s.match(/youtube\.com\/(?:c|user)\/([\w.-]+)/i);
  if (id) params = `id=${encodeURIComponent(id[1])}`;
  else if (handle) params = `forHandle=${encodeURIComponent("@" + handle[1])}`;
  else if (custom) params = `forUsername=${encodeURIComponent(custom[1])}`;
  else throw new Error("Use a YouTube channel URL, /channel/ID, or @handle.");
  const data = await yt(`channels?part=snippet,statistics,contentDetails,brandingSettings&${params}`, key);
  if (!data.items?.length) throw new Error("Channel not found. Check its URL or @handle.");
  return data.items[0];
}
async function getUploads(channel, key, limit) {
  const playlistId = channel.contentDetails?.relatedPlaylists?.uploads;
  if (!playlistId) return [];
  const ids = [];
  let pageToken = "";
  while (ids.length < limit) {
    const remaining = Math.min(50, limit - ids.length);
    let path = `playlistItems?part=contentDetails&playlistId=${encodeURIComponent(playlistId)}&maxResults=${remaining}`;
    if (pageToken) path += `&pageToken=${encodeURIComponent(pageToken)}`;
    const page = await yt(path, key);
    for (const item of page.items || []) {
      const id = item.contentDetails?.videoId;
      if (id) ids.push(id);
    }
    if (!page.nextPageToken || !(page.items || []).length) break;
    pageToken = page.nextPageToken;
  }
  const videos = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const data = await yt(`videos?part=snippet,statistics,contentDetails&id=${chunk.map(encodeURIComponent).join(",")}`, key);
    videos.push(...(data.items || []));
  }
  return videos;
}
async function discoverChannels(query, key, ownChannelId) {
  const data = await yt(`search?part=snippet&type=channel&maxResults=5&q=${encodeURIComponent(query)}`, key);
  const ids = (data.items || []).map(x => x.id?.channelId).filter(id => id && id !== ownChannelId);
  if (!ids.length) return [];
  const details = await yt(`channels?part=snippet,statistics,contentDetails&id=${ids.map(encodeURIComponent).join(",")}`, key);
  return details.items || [];
}
function buildDiscoveryTerms(channel) {
  const title = channel.snippet?.title || "";
  const description = (channel.snippet?.description || "").slice(0, 250);
  const keywords = channel.brandingSettings?.channel?.keywords || "";
  const cleaned = keywords.replace(/["']/g, " ").split(/\s+/).filter(x => x.length > 2).slice(0, 4).join(" ");
  return [cleaned || title, `${title} ${description.split(/[.!?]/)[0] || ""}`].map(x => x.trim()).filter(Boolean);
}
function makeCompetitorReport(c, videos, source) {
  const ranked = [...videos].sort((a, b) => Number(b.statistics?.viewCount || 0) - Number(a.statistics?.viewCount || 0));
  return {
    title: c.snippet?.title || "Unknown channel",
    channelId: c.id,
    source,
    description: (c.snippet?.description || "").slice(0, 500),
    subscriberCount: Number(c.statistics?.subscriberCount || 0),
    totalViews: Number(c.statistics?.viewCount || 0),
    videosReviewed: videos.length,
    videos: ranked.slice(0, 8).map(v => ({
      title: v.snippet?.title || "",
      description: (v.snippet?.description || "").slice(0, 300),
      views: Number(v.statistics?.viewCount || 0),
      publishedAt: v.snippet?.publishedAt || "",
      thumbnailUrl: bestThumbnail(v)
    }))
  };
}
function scoreChannelMetadata(channel) {
  const s = channel.snippet || {};
  const branding = channel.brandingSettings?.channel || {};
  const issues = [];
  let score = 100;
  if (!s.title || s.title.length < 3) { score -= 10; issues.push("Channel name is missing or too short."); }
  if (!s.description || s.description.trim().length < 100) { score -= 25; issues.push("Channel description is missing or very short; explain the channel's audience and topics."); }
  if (!branding.keywords) { score -= 20; issues.push("No channel keywords were found in public branding metadata."); }
  if (!s.customUrl) { score -= 5; issues.push("No custom channel URL was returned."); }
  if (!s.country) { score -= 5; issues.push("Channel country is not set or not publicly returned."); }
  return { score: Math.max(0, score), issues };
}
function scoreVideoMetadata(video) {
  const s = video.snippet || {};
  const title = s.title || "";
  const description = s.description || "";
  const tags = s.tags || [];
  const issues = [];
  let score = 100;
  if (title.length < 25) { score -= 12; issues.push("Title is short; consider making the topic and viewer benefit clearer."); }
  if (title.length > 70) { score -= 8; issues.push("Title may be too long and could be truncated on some surfaces."); }
  if (!description.trim()) { score -= 25; issues.push("Description is empty."); }
  else if (description.trim().length < 150) { score -= 12; issues.push("Description is brief; add a useful summary and relevant context."); }
  if (!tags.length) { score -= 8; issues.push("No public video tags were returned."); }
  if (!bestThumbnail(video)) { score -= 10; issues.push("No thumbnail URL was returned."); }
  return { score: Math.max(0, score), issues };
}
function bestThumbnail(video) {
  const t = video.snippet?.thumbnails || {};
  return t.maxres?.url || t.standard?.url || t.high?.url || t.medium?.url || t.default?.url || "";
}
async function getGeminiAnalysis(key, input) {
  const prompt = `You are a careful YouTube SEO auditor and growth strategist.
Analyze ONLY the supplied public metadata. Do not claim to know CTR, retention, impressions, traffic sources, revenue, or private competitor analytics.
Do not promise virality or ranking.
Return valid JSON only with this shape:
{
 "channelSeoScore": 0,
 "channelRecommendations": [],
 "videoAudits": [
  {"videoId":"","seoScore":0,"priority":"High|Medium|Low","issues":[],"suggestedTitles":[],"suggestedDescription":"","suggestedTags":[],"thumbnailAdvice":""}
 ],
 "competitorStrategy": [],
 "contentGaps": [],
 "findings": [],
 "experiments": [],
 "seoStrategy": [],
 "actionPlan7Days": [],
 "actionPlan30Days": []
}
For each supplied video, return one videoAudits entry. Keep suggestions truthful and specific.
DATA:
${JSON.stringify(input)}`;
  const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
  let lastError = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.35, maxOutputTokens: 12000 }
        })
      });
      const result = await response.json();
      if (response.ok) {
        const output = result.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
        if (!output) throw new Error("Gemini returned an empty response.");
        try { return JSON.parse(output); }
        catch (_) {
          const cleaned = output.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
          return JSON.parse(cleaned);
        }
      }
      lastError = result.error?.message || `Gemini request failed (${response.status}).`;
      if (![429, 500, 502, 503, 504].includes(response.status) || attempt === 3) throw new Error(lastError);
    } catch (error) {
      lastError = error.message || "Gemini request failed.";
      if (attempt === 3 || !/503|429|500|502|504|overload|temporar|fetch/i.test(lastError)) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 2000 * Math.pow(2, attempt)));
  }
  throw new Error(lastError || "Gemini is temporarily unavailable. Please try again.");
}
async function yt(path, key) {
  const response = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${encodeURIComponent(key)}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || "YouTube API request failed.");
  return data;
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/analyze" && request.method === "POST") {
      try {
        if (!env.YOUTUBE_API_KEY) {
          return json({ error: "YouTube API key is not configured in Cloudflare yet." }, 503);
        }
        const body = await request.json();
        const channelInput = String(body.channel || "").trim();
        const competitorInputs = Array.isArray(body.competitors) ? body.competitors.slice(0, 5) : [];
        if (!channelInput) return json({ error: "Enter your YouTube channel URL or @handle." }, 400);

        const own = await getChannel(channelInput, env.YOUTUBE_API_KEY);
        const ownVideos = await getRecentVideos(own, env.YOUTUBE_API_KEY, 30);
        const competitorReports = [];
        for (const input of competitorInputs) {
          try {
            const c = await getChannel(String(input), env.YOUTUBE_API_KEY);
            const videos = await getRecentVideos(c, env.YOUTUBE_API_KEY, 20);
            competitorReports.push({
              title: c.snippet.title,
              subscriberCount: c.statistics?.subscriberCount || null,
              videos: videos.map(v => ({
                title: v.snippet.title,
                views: Number(v.statistics?.viewCount || 0),
                publishedAt: v.snippet.publishedAt
              }))
            });
          } catch (e) {
            competitorReports.push({ input: String(input), error: e.message });
          }
        }

        const ranked = [...ownVideos].sort((a,b) => Number(b.statistics?.viewCount || 0) - Number(a.statistics?.viewCount || 0));
        const topTitle = ranked[0]?.snippet?.title || "not available";
        const findings = [
          `Reviewed ${ownVideos.length} recent public uploads from ${own.snippet.title}.`,
          `Your highest-viewed recent public upload is "${topTitle}". Compare its topic, opening and packaging with your newer uploads.`,
          `Successfully researched ${competitorReports.filter(x => !x.error).length} of ${competitorInputs.length} competitor channels.`,
          "Public data cannot reveal private CTR, audience retention, impressions, traffic sources or revenue. Connect your own YouTube Analytics in a later setup step for your private metrics."
        ];
        const experiments = [
          "Make a follow-up video on the topic of your strongest recent upload, but offer a new angle or useful payoff.",
          "Test two distinct thumbnail concepts and a title that clearly communicates one benefit or curiosity.",
          "Start with the most compelling moment or promised outcome; remove long introductions.",
          "Publish a small series around one audience interest and link related videos with playlists and end screens."
        ];

        return json({
          channelTitle: own.snippet.title,
          channelId: own.id,
          subscriberCount: own.statistics?.subscriberCount || null,
          viewCount: own.statistics?.viewCount || null,
          videosReviewed: ownVideos.length,
          competitorsReviewed: competitorReports.filter(x => !x.error).length,
          findings,
          experiments,
          topVideos: ranked.slice(0, 10).map(v => ({
            title: v.snippet.title,
            views: Number(v.statistics?.viewCount || 0),
            publishedAt: v.snippet.publishedAt
          })),
          competitors: competitorReports
        });
      } catch (e) {
        return json({ error: e.message || "Could not analyze this channel." }, 400);
      }
    }

    // Serve the existing single-page dashboard from the public/ folder.
    return env.ASSETS.fetch(request);
  }
};

async function getChannel(input, key) {
  const s = input.trim();
  let params;
  const id = s.match(/youtube\.com\/channel\/(UC[\w-]+)/i);
  const handle = s.match(/(?:youtube\.com\/@|^@)([\w.-]+)/i);
  const custom = s.match(/youtube\.com\/(?:c|user)\/([\w.-]+)/i);
  if (id) params = `id=${encodeURIComponent(id[1])}`;
  else if (handle) params = `forHandle=${encodeURIComponent("@"+handle[1])}`;
  else if (custom) params = `forUsername=${encodeURIComponent(custom[1])}`;
  else throw new Error("Use a YouTube channel URL, /channel/ID, or @handle.");
  const data = await yt(`channels?part=snippet,statistics,contentDetails&${params}`, key);
  if (!data.items?.length) throw new Error("Channel not found. Check its URL or @handle.");
  return data.items[0];
}

async function getRecentVideos(channel, key, limit) {
  const playlist = channel.contentDetails?.relatedPlaylists?.uploads;
  if (!playlist) return [];
  const p = await yt(`playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(playlist)}&maxResults=${limit}`, key);
  const ids = (p.items || []).map(x => x.contentDetails?.videoId).filter(Boolean);
  if (!ids.length) return [];
  const v = await yt(`videos?part=snippet,statistics&id=${ids.join(",")}`, key);
  return v.items || [];
}

async function yt(path, key) {
  const response = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${encodeURIComponent(key)}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || "YouTube API request failed.");
  return data;
}
function json(data, status=200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

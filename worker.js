export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/auth/google" && request.method === "GET") {
        requireEnv(env, ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "OAUTH_KV", "TOKEN_ENCRYPTION_KEY", "OWNER_EMAIL"]);
        const state = randomToken();
        await env.OAUTH_KV.put("oauth_state:" + state, "1", { expirationTtl: 600 });
        const scopes = [
          "openid", "email", "profile",
          "https://www.googleapis.com/auth/youtube",
          "https://www.googleapis.com/auth/youtube.upload",
          "https://www.googleapis.com/auth/youtube.readonly",
          "https://www.googleapis.com/auth/yt-analytics.readonly"
        ].join(" ");
        const params = new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID,
          redirect_uri: url.origin + "/auth/google/callback",
          response_type: "code", scope: scopes, access_type: "offline",
          prompt: "consent", include_granted_scopes: "true", state
        });
        return Response.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params, 302);
      }

      if (url.pathname === "/auth/google/callback" && request.method === "GET") {
        const code = url.searchParams.get("code"), state = url.searchParams.get("state");
        if (url.searchParams.get("error")) return json({error:"Google authorization was cancelled."},400);
        if (!code || !state || !(await env.OAUTH_KV.get("oauth_state:" + state))) return json({error:"Sign-in expired. Please connect again."},400);
        await env.OAUTH_KV.delete("oauth_state:" + state);
        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
          method:"POST", headers:{"Content-Type":"application/x-www-form-urlencoded"},
          body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:url.origin+"/auth/google/callback",grant_type:"authorization_code"})
        });
        const tokens = await tokenRes.json();
        if (!tokenRes.ok || !tokens.access_token) return json({error:"Google token exchange failed.",details:tokens.error_description||tokens.error},400);
        const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{Authorization:"Bearer "+tokens.access_token}});
        const user = await userRes.json();
        if (!userRes.ok || !user.email || user.email_verified !== true) return json({error:"Could not verify Google account."},401);
        if (user.email.toLowerCase() !== String(env.OWNER_EMAIL||"").toLowerCase()) return json({error:"This Google account is not the authorized owner account."},403);
        const ch = await yt("channels?part=snippet,statistics&mine=true",tokens.access_token);
        if (!ch.items?.length) return json({error:"No YouTube channel was found for this Google account."},404);
        let refreshToken = tokens.refresh_token;
        if (!refreshToken) {
          const old = await getOwnerRecord(env);
          refreshToken = old?.refreshToken;
        }
        if (!refreshToken) return json({error:"Google did not provide a refresh token. Remove this app's access from your Google Account, then connect again."},400);
        const owner = {email:user.email,channelId:ch.items[0].id,channelTitle:ch.items[0].snippet?.title||"YouTube channel",refreshToken,createdAt:new Date().toISOString()};
        await env.OAUTH_KV.put("owner:google",await encryptJson(env,owner));
        const sid=randomToken();
        await env.OAUTH_KV.put("session:"+sid,JSON.stringify({email:user.email}),{expirationTtl:2592000});
        return new Response(null,{status:302,headers:{Location:url.origin+"/", "Set-Cookie":"vga_session="+sid+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000"}});
      }

      if (url.pathname === "/auth/logout" && request.method === "POST") {
        const sid=cookie(request,"vga_session");
        if(sid) await env.OAUTH_KV.delete("session:"+sid);
        return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json","Set-Cookie":"vga_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"}});
      }

      if (url.pathname === "/api/health") return json({ok:true,youtubeKeyConfigured:!!env.YOUTUBE_API_KEY,cloudflareAiConfigured:!!env.AI,aiModel:"@cf/zai-org/glm-4.7-flash",oauthConfigured:!!(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.OAUTH_KV&&env.TOKEN_ENCRYPTION_KEY&&env.OWNER_EMAIL)});

      if (url.pathname === "/api/me") {
        const session=await getSession(request,env), owner=await getOwnerRecord(env);
        if(!session||!owner) return json({connected:false});
        return json({connected:true,email:owner.email,channelId:owner.channelId,channelTitle:owner.channelTitle});
      }

      if (url.pathname === "/api/channel" && request.method === "GET") {
        const {token,owner}=await authorized(request,env);
        const d=await yt("channels?part=snippet,statistics,contentDetails,brandingSettings,status&id="+encodeURIComponent(owner.channelId),token);
        if(!d.items?.length) throw new Error("Connected channel could not be loaded.");
        const c=d.items[0];
        return json({channel:c,uploadsPlaylistId:c.contentDetails?.relatedPlaylists?.uploads||null});
      }

      if (url.pathname === "/api/videos" && request.method === "GET") {
        const {token,owner}=await authorized(request,env);
        const limit=Math.min(Math.max(Number(url.searchParams.get("limit")||50),1),100);
        const c=await yt("channels?part=contentDetails&id="+encodeURIComponent(owner.channelId),token);
        const pid=c.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
        if(!pid) return json({videos:[]});
        const ids=[]; let pageToken="";
        while(ids.length<limit){
          let p="playlistItems?part=contentDetails&playlistId="+encodeURIComponent(pid)+"&maxResults="+Math.min(50,limit-ids.length);
          if(pageToken)p+="&pageToken="+encodeURIComponent(pageToken);
          const pg=await yt(p,token); for(const it of pg.items||[]) if(it.contentDetails?.videoId)ids.push(it.contentDetails.videoId);
          if(!pg.nextPageToken)break; pageToken=pg.nextPageToken;
        }
        const videos=[];
        for(let i=0;i<ids.length;i+=50){const d=await yt("videos?part=snippet,statistics,status,contentDetails&id="+ids.slice(i,i+50).join(","),token);videos.push(...(d.items||[]));}
        return json({videos});
      }

      if (url.pathname === "/api/video/update" && request.method === "POST") {
        const {token}=await authorized(request,env); const b=await request.json();
        if(!b.videoId) return json({error:"Video ID is required."},400);
        const old=await yt("videos?part=snippet,status&id="+encodeURIComponent(b.videoId),token);
        if(!old.items?.length) return json({error:"Video not found or not editable."},404);
        const v=old.items[0], s=v.snippet||{}, st=v.status||{};
        const snippet={...s};
        for(const k of ["title","description","tags","categoryId"]) if(b[k]!==undefined) snippet[k]=b[k];
        if(typeof snippet.tags==="string") snippet.tags=snippet.tags.split(",").map(x=>x.trim()).filter(Boolean);
        const status={...st};
        if(b.privacyStatus) status.privacyStatus=b.privacyStatus;
        if(typeof b.selfDeclaredMadeForKids==="boolean") status.selfDeclaredMadeForKids=b.selfDeclaredMadeForKids;
        const body={id:b.videoId,snippet,status};
        const updated=await yt("videos?part=snippet,status",token,{method:"PUT",body:JSON.stringify(body)});
        return json({success:true,video:updated});
      }

      if (url.pathname === "/api/channel/update" && request.method === "POST") {
        const {token,owner}=await authorized(request,env); const b=await request.json();
        const d=await yt("channels?part=brandingSettings,status&id="+encodeURIComponent(owner.channelId),token);
        if(!d.items?.length) throw new Error("Channel not found.");
        const c=d.items[0], brandingSettings={...(c.brandingSettings||{}),channel:{...(c.brandingSettings?.channel||{})}};
        if(b.description!==undefined) brandingSettings.channel.description=String(b.description).slice(0,5000);
        if(b.country!==undefined) brandingSettings.channel.country=String(b.country).trim().toUpperCase().slice(0,2);
        if(b.keywords!==undefined) brandingSettings.channel.keywords=String(b.keywords).trim().slice(0,500);
        const updated=await yt("channels?part=brandingSettings",token,{method:"PUT",body:JSON.stringify({id:owner.channelId,brandingSettings})});
        let audienceUpdated=null;
        if(typeof b.selfDeclaredMadeForKids==="boolean") audienceUpdated=await yt("channels?part=status",token,{method:"PUT",body:JSON.stringify({id:owner.channelId,status:{selfDeclaredMadeForKids:b.selfDeclaredMadeForKids}})});
        return json({success:true,channel:updated,audience:audienceUpdated?.status?.selfDeclaredMadeForKids});
      }

      if (url.pathname === "/api/channel/banner" && request.method === "POST") {
        const {token,owner}=await authorized(request,env); const form=await request.formData(),file=form.get("banner");
        if(!file||typeof file.arrayBuffer!=="function") return json({error:"Choose a channel banner image."},400);
        if(!["image/jpeg","image/png"].includes(file.type)) return json({error:"Channel banner must be a JPG or PNG image."},400);
        if(file.size>6*1024*1024) return json({error:"YouTube channel banners must be 6 MB or smaller."},400);
        const uploaded=await fetch("https://www.googleapis.com/upload/youtube/v3/channelBanners/insert?channelId="+encodeURIComponent(owner.channelId),{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":file.type},body:await file.arrayBuffer()});
        const banner=await uploaded.json(); if(!uploaded.ok) throw new Error(banner.error?.message||"YouTube rejected the banner image.");
        const current=await yt("channels?part=brandingSettings&id="+encodeURIComponent(owner.channelId),token);
        const settings={...(current.items?.[0]?.brandingSettings||{}),channel:{...(current.items?.[0]?.brandingSettings?.channel||{})},image:{...(current.items?.[0]?.brandingSettings?.image||{}),bannerExternalUrl:banner.url}};
        await yt("channels?part=brandingSettings",token,{method:"PUT",body:JSON.stringify({id:owner.channelId,brandingSettings:settings})});
        return json({success:true,message:"Channel banner updated.",bannerUrl:banner.url});
      }

      if (url.pathname === "/api/autopilot/best-time" && request.method === "GET") {
        const {token,owner}=await authorized(request,env);
        const ch=await yt("channels?part=contentDetails&id="+encodeURIComponent(owner.channelId),token);
        const playlist=ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
        if(!playlist) return json({success:true,sampleSize:0,recommendation:null,buckets:[],note:"No uploads playlist was found for this channel."});
        const ids=[]; let pageToken="";
        while(ids.length<100){
          let path="playlistItems?part=contentDetails&playlistId="+encodeURIComponent(playlist)+"&maxResults="+Math.min(50,100-ids.length);
          if(pageToken)path+="&pageToken="+encodeURIComponent(pageToken);
          const pg=await yt(path,token);
          for(const item of pg.items||[]) if(item.contentDetails?.videoId) ids.push(item.contentDetails.videoId);
          if(!pg.nextPageToken)break; pageToken=pg.nextPageToken;
        }
        const all=[];
        for(let i=0;i<ids.length;i+=50){const d=await yt("videos?part=snippet,statistics&id="+ids.slice(i,i+50).join(","),token);all.push(...(d.items||[]));}
        const buckets=new Map();
        for(const v of all){
          const published=v.snippet?.publishedAt; if(!published)continue;
          const dt=new Date(published); if(Number.isNaN(dt.getTime()))continue;
          const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Karachi",weekday:"short",hour:"2-digit",hourCycle:"h23"}).formatToParts(dt);
          const day=parts.find(x=>x.type==="weekday")?.value||""; const hour=Number(parts.find(x=>x.type==="hour")?.value||0);
          const ageDays=Math.max(1,(Date.now()-dt.getTime())/86400000); const views=Number(v.statistics?.viewCount||0);
          const key=day+"-"+hour; const b=buckets.get(key)||{day,hour,count:0,totalRate:0,totalViews:0};
          b.count++;b.totalRate+=views/ageDays;b.totalViews+=views;buckets.set(key,b);
        }
        const ranked=[...buckets.values()].map(b=>({...b,averageViewsPerDay:Math.round(b.totalRate/b.count),averageViews:Math.round(b.totalViews/b.count)})).filter(b=>b.count>=1).sort((a,b)=>b.averageViewsPerDay-a.averageViewsPerDay);
        const best=ranked[0]||null;
        return json({success:true,sampleSize:all.length,recommendation:best?{day:best.day,hour:best.hour,localTime:String(best.hour).padStart(2,"0")+":00",timezone:"Asia/Karachi",basis:"Average public views per day grouped by each upload's Pakistan-local publish hour and weekday."}:null,buckets:ranked.slice(0,12),note:"This is a directional estimate from your own public upload view counts and publish times, not YouTube Studio's viewer-online heatmap. The official API does not expose that hourly heatmap. Small samples are unreliable; test several slots."});
      }

      if (url.pathname === "/api/upload" && request.method === "POST") {
        const {token}=await authorized(request,env);
        const form=await request.formData(), file=form.get("video");
        if(!file || typeof file.arrayBuffer!=="function") return json({error:"Choose a video file."},400);
        if(file.size>45*1024*1024) return json({error:"Video uploads through this Worker are limited to 45 MB. Use YouTube Studio for larger files."},413);
        const title=String(form.get("title")||"").trim();
        if(!title) return json({error:"Video title is required."},400);
        if(title.length>100) return json({error:"YouTube video titles must be 100 characters or fewer."},400);
        const tags=String(form.get("tags")||"").split(",").map(x=>x.trim()).filter(Boolean);
        const publishAtRaw=String(form.get("publishAt")||"").trim();
        let privacyStatus=["private","unlisted","public"].includes(form.get("privacyStatus"))?form.get("privacyStatus"):"private";
        const metadata={snippet:{title,description:String(form.get("description")||""),tags,categoryId:String(form.get("categoryId")||"22")},status:{privacyStatus}};
        if(publishAtRaw){const publishAt=new Date(publishAtRaw);if(Number.isNaN(publishAt.getTime())||publishAt.getTime()<Date.now()+60000)return json({error:"Scheduled publish time must be a valid future date at least one minute from now."},400);metadata.status.privacyStatus="private";metadata.status.publishAt=publishAt.toISOString();}
        const audience=form.get("selfDeclaredMadeForKids"); if(audience==="true"||audience==="false") metadata.status.selfDeclaredMadeForKids=audience==="true";
        const boundary="vga"+randomToken();
        const head="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify(metadata)+"\r\n--"+boundary+"\r\nContent-Type: "+(file.type||"application/octet-stream")+"\r\n\r\n";
        const tail="\r\n--"+boundary+"--";
        const enc=new TextEncoder(), fb=new Uint8Array(await file.arrayBuffer());
        const h=enc.encode(head), t=enc.encode(tail), body=new Uint8Array(h.length+fb.length+t.length);
        body.set(h);body.set(fb,h.length);body.set(t,h.length+fb.length);
        const up=await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"multipart/related; boundary="+boundary},body});
        const result=await up.json();
        if(!up.ok) return json({error:result.error?.message||"YouTube upload failed.",details:result},up.status);
        return json({success:true,video:result});
      }

      if (url.pathname === "/api/video/thumbnail" && request.method === "POST") {
        const {token}=await authorized(request,env); const form=await request.formData();
        const videoId=String(form.get("videoId")||""), file=form.get("thumbnail");
        if(!videoId||!file||typeof file.arrayBuffer!=="function") return json({error:"Video and thumbnail are required."},400);
        const mime=file.type||"image/jpeg";
        if(!["image/jpeg","image/png"].includes(mime)) return json({error:"Thumbnail must be JPG or PNG."},400);
        if(file.size>2*1024*1024) return json({error:"Custom thumbnails must be 2 MB or smaller."},400);
        const r=await fetch("https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId="+encodeURIComponent(videoId),{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":mime},body:await file.arrayBuffer()});
        const d=await r.json(); if(!r.ok)return json({error:d.error?.message||"Thumbnail upload failed."},r.status);
        return json({success:true,result:d});
      }

      if (url.pathname === "/api/keywords" && request.method === "POST") {
        const {token}=await authorized(request,env); const b=await request.json(), q=String(b.query||"").trim();
        if(!q)return json({error:"Enter a keyword."},400);
        const sug=await fetch("https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q="+encodeURIComponent(q));
        const sd=await sug.json(); const suggestions=(sd[1]||[]).slice(0,15);
        const sr=await yt("search?part=snippet&type=video&maxResults=10&order=relevance&q="+encodeURIComponent(q),token);
        const ids=(sr.items||[]).map(x=>x.id?.videoId).filter(Boolean);
        let videos=[];
        if(ids.length){const vd=await yt("videos?part=statistics&id="+ids.join(","),token);videos=vd.items||[];}
        return json({query:q,suggestions,resultsCount:(sr.pageInfo?.totalResults||0),sampleVideos:videos.map(v=>({views:Number(v.statistics?.viewCount||0)})),note:"YouTube does not provide exact keyword search volume through this API. Competition is a directional estimate from a small sample."});
      }

      if (url.pathname === "/api/viral" && request.method === "POST") {
        const {token}=await authorized(request,env); const b=await request.json(), q=String(b.query||"").trim();
        if(!q)return json({error:"Enter a topic or niche."},400);
        const d=await yt("search?part=snippet&type=video&order=viewCount&publishedAfter="+encodeURIComponent(new Date(Date.now()-90*86400000).toISOString())+"&maxResults=20&q="+encodeURIComponent(q),token);
        const ids=(d.items||[]).map(x=>x.id?.videoId).filter(Boolean); let stats=[];
        if(ids.length){const v=await yt("videos?part=snippet,statistics&id="+ids.join(","),token);stats=v.items||[];}
        return json({query:q,videos:stats.map(v=>({id:v.id,title:v.snippet?.title,channelTitle:v.snippet?.channelTitle,publishedAt:v.snippet?.publishedAt,views:Number(v.statistics?.viewCount||0),likes:Number(v.statistics?.likeCount||0),thumbnail:v.snippet?.thumbnails?.medium?.url||v.snippet?.thumbnails?.default?.url, url:"https://www.youtube.com/watch?v="+v.id})).sort((a,b)=>b.views-a.views),note:"Results are public view-count leaders from the last 90 days, not a guarantee that a video is currently trending or will go viral."});
      }

      if (url.pathname === "/api/competitors" && request.method === "POST") {
        const {token,owner}=await authorized(request,env);
        const b=await request.json(), query=String(b.query||"").trim();
        if(!query) return json({error:"Enter your channel niche or a topic to find competitors."},400);
        const apiKey=env.YOUTUBE_API_KEY;
        const max=Math.min(10,Math.max(3,Number(b.limit)||8));
        const region=String(b.region||"PK").toUpperCase().slice(0,2);
        const regionNames={PK:"Pakistan",US:"United States",GB:"United Kingdom",IN:"India",CA:"Canada",AU:"Australia",AE:"United Arab Emirates"};
        const market=regionNames[region]||region;
        const searchPath="search?part=snippet&type=channel&maxResults="+max+"&q="+encodeURIComponent(query+" "+market);
        let sd;
        if(apiKey){const search=await fetch("https://www.googleapis.com/youtube/v3/"+searchPath+"&key="+encodeURIComponent(apiKey));sd=await search.json();if(!search.ok)throw new Error(sd.error?.message||"YouTube competitor search failed.");}
        else sd=await yt(searchPath,token);
        const ids=(sd.items||[]).map(x=>x.id?.channelId).filter(Boolean).filter(id=>id!==owner.channelId);
        if(!ids.length) return json({query,competitors:[],insights:"No public competitor channels were found for this search. Try a broader niche phrase.",note:"Only publicly visible channel data is available."});
        let channelsData;
        if(apiKey){const cd=await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&id="+ids.join(",")+"&key="+encodeURIComponent(apiKey));channelsData=await cd.json();if(!cd.ok)throw new Error(channelsData.error?.message||"Could not load competitor channel statistics.");}
        else channelsData=await yt("channels?part=snippet,statistics,contentDetails&id="+ids.join(","),token);
        const competitors=(channelsData.items||[]).map(c=>({
          channelId:c.id,title:c.snippet?.title||"YouTube channel",description:(c.snippet?.description||"").slice(0,500),
          customUrl:c.snippet?.customUrl||"",thumbnail:c.snippet?.thumbnails?.medium?.url||c.snippet?.thumbnails?.default?.url||"",
          subscribers:Number(c.statistics?.subscriberCount||0),totalViews:Number(c.statistics?.viewCount||0),videoCount:Number(c.statistics?.videoCount||0),
          averageViewsPerPublishedVideo:Math.round(Number(c.statistics?.viewCount||0)/Math.max(1,Number(c.statistics?.videoCount||0))),
          uploadsPlaylistId:c.contentDetails?.relatedPlaylists?.uploads||"",recentVideos:[]
        }));
        // Collect a small, bounded sample of recent public uploads to compare current topics.
        const playlistResults=await Promise.all(competitors.slice(0,8).map(async c=>{
          if(!c.uploadsPlaylistId)return {channelId:c.channelId,ids:[]};
          let d;
          if(apiKey){const r=await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId="+encodeURIComponent(c.uploadsPlaylistId)+"&maxResults=8&key="+encodeURIComponent(apiKey));d=await r.json();if(!r.ok)return {channelId:c.channelId,ids:[]};}
          else {try{d=await yt("playlistItems?part=contentDetails&playlistId="+encodeURIComponent(c.uploadsPlaylistId)+"&maxResults=8",token)}catch{return {channelId:c.channelId,ids:[]}}}
          return {channelId:c.channelId,ids:(d.items||[]).map(x=>x.contentDetails?.videoId).filter(Boolean)};
        }));
        const videoIds=[...new Set(playlistResults.flatMap(x=>x.ids))].slice(0,50);
        let videoMap={};
        if(videoIds.length){let vd;if(apiKey){const vr=await fetch("https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id="+videoIds.join(",")+"&key="+encodeURIComponent(apiKey));vd=await vr.json();if(!vr.ok)vd={items:[]};}else vd=await yt("videos?part=snippet,statistics&id="+videoIds.join(","),token);for(const v of vd.items||[])videoMap[v.id]=v;}
        for(const item of playlistResults){const c=competitors.find(x=>x.channelId===item.channelId);if(!c)continue;c.recentVideos=item.ids.map(id=>videoMap[id]).filter(Boolean).map(v=>({id:v.id,title:v.snippet?.title||"",publishedAt:v.snippet?.publishedAt||"",views:Number(v.statistics?.viewCount||0),likes:Number(v.statistics?.likeCount||0),url:"https://www.youtube.com/watch?v="+v.id})).sort((a,b)=>b.views-a.views);c.averageRecentViews=c.recentVideos.length?Math.round(c.recentVideos.reduce((n,v)=>n+v.views,0)/c.recentVideos.length):0;c.topRecentVideo=c.recentVideos[0]||null;c.viewsPerSubscriber=c.subscribers?Number((c.averageRecentViews/c.subscribers).toFixed(2)):null;delete c.uploadsPlaylistId;}
        competitors.sort((a,b)=>b.averageRecentViews-a.averageRecentViews||b.subscribers-a.subscribers);
        let insights=null;
        if(env.AI){
          try{
            const insightResult=await cloudflareAI(env,"You are a YouTube competitor research analyst. Use only the supplied public facts. Identify recurring topic patterns, packaging approaches and realistic content gaps. Never claim private analytics, CTR, retention, revenue or guaranteed virality. Return concise plain text with headings and 5 practical actions.",JSON.stringify({ownerChannel:owner.channelTitle,niche:query,market,competitors:competitors.map(c=>({title:c.title,subscribers:c.subscribers,averageRecentViews:c.averageRecentViews,viewsPerSubscriber:c.viewsPerSubscriber,recentVideos:c.recentVideos.slice(0,5).map(v=>({title:v.title,views:v.views}))}))}),1000);
            insights=aiText(insightResult);
          }catch(e){insights="Competitor data was loaded, but AI strategy analysis was unavailable: "+e.message;}
        }
        return json({query,region,market,competitors,competitorsReviewed:competitors.length,insights,note:"Competitors are ranked using a small sample of recent public uploads and channel statistics. View counts change over time. YouTube does not expose competitors' private impressions, click-through rate, retention, revenue or traffic sources."});
      }

      if (url.pathname === "/api/coach" && request.method === "POST") {
        const {owner}=await authorized(request,env); const b=await request.json();
        const prompt=String(b.question||"").trim(); if(!prompt)return json({error:"Write a question first."},400);
        if(prompt.length>1500)return json({error:"Please keep your question under 1,500 characters."},400);
        const context=String(b.context||"").slice(0,7000);
        if(!env.AI) return json({error:"Cloudflare Workers AI binding AI is not enabled for this Worker. Check wrangler.jsonc and the Worker AI binding."},503);
        try{
          const answer=await cloudflareAI(env,"You are a practical YouTube growth coach for a creator. Give a direct answer, then 3 to 5 numbered actions. Use the supplied channel facts only; do not invent analytics, promise virality, or recommend misleading metadata. Distinguish evidence from hypotheses. Keep the response under 250 words and use plain text, not JSON.",`Channel: ${owner.channelTitle}\nContext: ${context}\nCreator question: ${prompt}`,1200);
          return json({answer:aiText(answer),model:"@cf/zai-org/glm-4.7-flash"});
        }catch(e){const msg=e.message||"Cloudflare AI failed.";return json({error:msg},/limit|quota|429|capacity|3040/i.test(msg)?429:503)}
      }

      if (url.pathname === "/api/channel/recommendations" && request.method === "POST") {
        const {token,owner}=await authorized(request,env);
        const c=await yt("channels?part=snippet,statistics,brandingSettings&id="+encodeURIComponent(owner.channelId),token);
        const channel=c.items?.[0]; if(!channel) throw new Error("Channel not found.");
        const recent=await publicUploadsForOwner(owner.channelId,token,env,20);
        const payload={channel:{title:channel.snippet?.title,description:channel.brandingSettings?.channel?.description||channel.snippet?.description,country:channel.brandingSettings?.channel?.country||channel.snippet?.country,keywords:channel.brandingSettings?.channel?.keywords,subscribers:channel.statistics?.subscriberCount,views:channel.statistics?.viewCount,videoCount:channel.statistics?.videoCount,hasBanner:!!channel.brandingSettings?.image?.bannerExternalUrl},recentVideos:recent.map(v=>({title:v.snippet?.title,description:(v.snippet?.description||"").slice(0,250),views:v.statistics?.viewCount,likes:v.statistics?.likeCount}))};
        const advice=await cloudflareAI(env,"You are an evidence-led YouTube channel strategist. This channel strategy is for general audiences and adults, not specifically children. Do not recommend falsely labeling child-directed videos. Return valid JSON only with keys: summary (string), strengths (array of strings), priorities (array of strings), suggestedDescription (string), suggestedKeywords (array of strings), brandingAdvice (array of strings), contentIdeas (array of strings), monetizationReadiness (array of strings), sevenDayPlan (array of strings). Do not invent analytics or guarantee virality.",JSON.stringify(payload));
        return json({recommendations:advice,channel:payload.channel});
      }

      if (url.pathname === "/api/video/recommendations" && request.method === "POST") {
        const {token,owner}=await authorized(request,env); const b=await request.json();
        if(!b.videoId) return json({error:"Choose a video first."},400);
        const d=await yt("videos?part=snippet,statistics,status,contentDetails&id="+encodeURIComponent(b.videoId),token);
        const v=d.items?.[0]; if(!v) throw new Error("Video not found.");
        const advice=await cloudflareAI(env,"You are an evidence-led YouTube video SEO strategist for general audiences and adults. Analyze the supplied metadata and public stats. Return valid JSON only with keys: diagnosis (string), titleOptions (array of five strings), bestTitle (string), improvedDescription (string), suggestedTags (array of strings), thumbnailConcept (string), retentionActions (array of strings), applyNotes (array of strings). Never promise virality. Do not invent CTR, impressions or retention.",JSON.stringify({channel:owner.channelTitle,video:{title:v.snippet?.title,description:v.snippet?.description,tags:v.snippet?.tags,categoryId:v.snippet?.categoryId,views:v.statistics?.viewCount,likes:v.statistics?.likeCount,privacy:v.status?.privacyStatus}}));
        return json({recommendations:advice,videoId:v.id});
      }

      if (url.pathname === "/api/ai/create" && request.method === "POST") {
        await authorized(request,env);
        if(!env.AI) return json({error:"Cloudflare Workers AI binding is not configured. Add an AI binding named AI to this Worker."},503);
        const b=await request.json(), topic=String(b.topic||"").trim();
        if(!topic)return json({error:"Enter a topic or idea."},400);
        const system="You are an expert YouTube creator strategist for general audiences and adults, not specifically child-directed content. Return a complete, practical production pack as valid JSON only, with exactly these keys: concept (string), hook (string), titleIdeas (array of five strings), script (string), scenes (array of six objects, each with sceneNumber, durationSeconds (10), visualPrompt, narration, and onScreenText), description (string), tags (array of relevant strings), thumbnailPrompt (string), productionNotes (string). Structure scenes as consecutive approximately 10-second clips that can be created separately and assembled into one coherent story. Maintain character, setting, wardrobe and visual continuity across scenes. Use normal JSON characters, never HTML-encode brackets or ampersands, and do not wrap JSON in Markdown fences. Avoid copyrighted characters and misleading claims. Do not claim to generate video files. Never recommend marking genuinely child-directed content as not made for kids.";
        const prompt=`Create a complete YouTube video production pack for this topic: ${topic}. Target audience: ${String(b.audience||"general audience and adults; not specifically made for kids")}. Format: ${String(b.format||"YouTube Shorts made from connected 10-second clips")}. Return the result as a JSON object.`;
        const pack=await cloudflareAI(env,system,prompt);
        return json({status:"completed",pack,toolNote:"Your video plan is ready. Open the built-in Video Editor to assemble your own scene images, captions and audio into a WebM video, then prepare it for direct YouTube upload."});
      }

      if (url.pathname === "/api/analyze" && request.method === "POST") {
        const b=await request.json(), channel=String(b.channel||"").trim();
        if(!channel)return json({error:"Enter a YouTube channel URL or @handle."},400);
        const key=env.YOUTUBE_API_KEY;if(!key)return json({error:"YOUTUBE_API_KEY is not configured."},503);
        const c=await publicChannel(channel,key), videos=await publicUploads(c,key,Math.min(100,Number(b.maxVideos)||50));
        const audit=basicAudit(c,videos);
        const ai=env.AI?await cloudflareAI(env,"You are a YouTube channel strategist. Return JSON with channelRecommendations (array), findings (array), actionPlan7Days (array), actionPlan30Days (array), contentGaps (array), competitorStrategy (array).",JSON.stringify({channel:{title:c.snippet?.title,description:c.snippet?.description,subs:c.statistics?.subscriberCount,views:c.statistics?.viewCount},audit,videos:videos.slice(0,30).map(v=>({title:v.snippet?.title,views:v.statistics?.viewCount,description:(v.snippet?.description||"").slice(0,300)}))})): {};
        return json({success:true,channelTitle:c.snippet?.title,channelId:c.id,subscriberCount:Number(c.statistics?.subscriberCount||0),viewCount:Number(c.statistics?.viewCount||0),totalPublicVideos:Number(c.statistics?.videoCount||0),videosReviewed:videos.length,channelSeoScore:audit.score,channelAudit:audit,videos:videos.map(v=>({videoId:v.id,title:v.snippet?.title,description:v.snippet?.description,views:Number(v.statistics?.viewCount||0),thumbnailUrl:v.snippet?.thumbnails?.medium?.url||"",seoScore:basicVideoScore(v),issues:basicVideoIssues(v)})),competitors:[],competitorsReviewed:0,competitorStrategy:ai.competitorStrategy||[],contentGaps:ai.contentGaps||[],findings:ai.findings||[],experiments:[],seoStrategy:[],actionPlan7Days:ai.actionPlan7Days||[],actionPlan30Days:ai.actionPlan30Days||[],channelRecommendations:ai.channelRecommendations||[],limitations:["Public API data cannot reveal private impressions, CTR, audience retention, traffic sources or revenue.","Scores are diagnostic checklists, not YouTube ranking scores."]});
      }

      return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found",{status:404});
    } catch (e) {
      return json({error:e.message||"Request failed."},500);
    }
  }
};

function requireEnv(env,keys){const missing=keys.filter(k=>!env[k]);if(missing.length)throw new Error("Missing Worker configuration: "+missing.join(", "));}
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});}
function randomToken(){const b=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=/g,"");}
function cookie(req,name){const c=req.headers.get("Cookie")||"",m=c.match(new RegExp("(?:^|;\\s*)"+name+"=([^;]*)"));return m?decodeURIComponent(m[1]):"";}
async function getSession(req,env){if(!env.OAUTH_KV)return null;const id=cookie(req,"vga_session");if(!id)return null;const x=await env.OAUTH_KV.get("session:"+id);try{return x?JSON.parse(x):null}catch{return null}}
async function key(env){const h=env.TOKEN_ENCRYPTION_KEY;if(!h||!/^[0-9a-f]{64}$/i.test(h))throw new Error("TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters.");return crypto.subtle.importKey("raw",Uint8Array.from(h.match(/.{2}/g),x=>parseInt(x,16)),{name:"AES-GCM"},false,["encrypt","decrypt"]);}
function b64(b){let s="";for(let i=0;i<b.length;i+=0x8000)s+=String.fromCharCode(...b.subarray(i,i+0x8000));return btoa(s);}
function unb64(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
async function encryptJson(env,v){const iv=crypto.getRandomValues(new Uint8Array(12)),data=new TextEncoder().encode(JSON.stringify(v)),enc=await crypto.subtle.encrypt({name:"AES-GCM",iv},await key(env),data),out=new Uint8Array(12+enc.byteLength);out.set(iv);out.set(new Uint8Array(enc),12);return b64(out);}
async function decryptJson(env,s){const a=unb64(s),iv=a.slice(0,12),data=await crypto.subtle.decrypt({name:"AES-GCM",iv},await key(env),a.slice(12));return JSON.parse(new TextDecoder().decode(data));}
async function getOwnerRecord(env){const x=await env.OAUTH_KV.get("owner:google");return x?decryptJson(env,x):null;}
async function authorized(req,env){
  const session=await getSession(req,env),owner=await getOwnerRecord(env);
  if(!session||!owner||session.email?.toLowerCase()!==String(env.OWNER_EMAIL||"").toLowerCase())throw new Error("Connect your authorized YouTube account first.");
  let accessToken=owner.accessToken, expiry=Number(owner.expiryDate||0);
  if(!accessToken||expiry<Date.now()+60000){
    const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,refresh_token:owner.refreshToken,grant_type:"refresh_token"})});
    const d=await r.json();if(!r.ok||!d.access_token)throw new Error("Could not refresh Google access. Reconnect your YouTube account.");
    owner.accessToken=d.access_token;owner.expiryDate=Date.now()+Number(d.expires_in||3600)*1000;await env.OAUTH_KV.put("owner:google",await encryptJson(env,owner));accessToken=d.access_token;
  }
  return {token:accessToken,owner};
}
async function yt(path,token,opts={}){const r=await fetch("https://www.googleapis.com/youtube/v3/"+path,{method:opts.method||"GET",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:opts.body});const d=await r.json();if(!r.ok)throw new Error(d.error?.message||"YouTube API request failed ("+r.status+").");return d;}
async function publicChannel(input,key){let s=String(input).trim(),p;const id=s.match(/youtube\.com\/channel\/(UC[\w-]+)/i),h=s.match(/(?:youtube\.com\/@|^@)([\w.-]+)/i);if(id)p="id="+encodeURIComponent(id[1]);else if(h)p="forHandle="+encodeURIComponent("@"+h[1]);else throw new Error("Use a YouTube channel URL or @handle.");const d=await yt("channels?part=snippet,statistics,contentDetails,brandingSettings&"+p,key);if(!d.items?.length)throw new Error("Channel not found.");return d.items[0];}
async function publicUploads(c,key,limit){const pid=c.contentDetails?.relatedPlaylists?.uploads;if(!pid)return[];const ids=[];let page="";while(ids.length<limit){let p="playlistItems?part=contentDetails&playlistId="+encodeURIComponent(pid)+"&maxResults="+Math.min(50,limit-ids.length);if(page)p+="&pageToken="+encodeURIComponent(page);const d=await yt(p,key);for(const x of d.items||[])ids.push(x.contentDetails.videoId);if(!d.nextPageToken)break;page=d.nextPageToken;}const out=[];for(let i=0;i<ids.length;i+=50){const d=await yt("videos?part=snippet,statistics&id="+ids.slice(i,i+50).join(","),key);out.push(...(d.items||[]));}return out;}
function basicAudit(c,vs){const issues=[];let score=100;const desc=c.snippet?.description||"",kw=c.brandingSettings?.channel?.keywords||"";if(desc.length<100){score-=25;issues.push("Expand your channel description to explain the audience, topics and upload value.");}if(!kw){score-=15;issues.push("Add relevant channel keywords in channel settings.");}if(!c.snippet?.country){score-=5;issues.push("Set the channel country if appropriate.");}if(!vs.length){score-=20;issues.push("No public uploads were found.");}return{score:Math.max(0,score),issues};}
function basicVideoIssues(v){const s=v.snippet||{},a=[];if((s.title||"").length<35)a.push("Consider a clearer, more descriptive title.");if((s.description||"").length<150)a.push("Add a useful description with context and related phrases.");if(!(s.tags||[]).length)a.push("Add a small set of accurate tags.");return a;}
function basicVideoScore(v){return Math.max(0,100-basicVideoIssues(v).length*15);}
function aiText(value){
  if(typeof value==="string") return value;
  if(value&&typeof value.answer==="string") return value.answer;
  if(value&&typeof value.recommendations==="string") return value.recommendations;
  if(value&&typeof value.response==="string") return value.response;
  if(value&&typeof value.output_text==="string") return value.output_text;
  return JSON.stringify(value,null,2);
}
async function publicUploadsForOwner(channelId,token,env,limit){
  const c=await yt("channels?part=contentDetails&id="+encodeURIComponent(channelId),token);
  const pid=c.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;if(!pid)return[];
  const pg=await yt("playlistItems?part=contentDetails&playlistId="+encodeURIComponent(pid)+"&maxResults="+Math.min(50,limit),token);
  const ids=(pg.items||[]).map(x=>x.contentDetails?.videoId).filter(Boolean);if(!ids.length)return[];
  const v=await yt("videos?part=snippet,statistics&id="+ids.join(","),token);return v.items||[];
}
async function cloudflareAI(env,system,prompt,maxTokens=3000){
  if(!env.AI) throw new Error("Cloudflare Workers AI is not connected. Add an AI binding named AI in your Worker settings.");
  const model="@cf/zai-org/glm-4.7-flash";
  let result;
  try{
    result=await env.AI.run(model,{
      messages:[
        {role:"system",content:system},
        {role:"user",content:prompt}
      ],
      max_completion_tokens:maxTokens,
      temperature:0.7
    });
  }catch(e){
    const message=String(e?.message||e);
    if(/limit|quota|neuron|billing|capacity|429|3040/i.test(message)){
      throw new Error("Cloudflare AI free daily allowance may be exhausted or the model is temporarily busy. Try again after the daily reset. Details: "+message);
    }
    throw new Error("Cloudflare Workers AI request failed: "+message);
  }
  let raw="";
  if(typeof result==="string") raw=result;
  else if(typeof result?.response==="string") raw=result.response;
  else if(typeof result?.output_text==="string") raw=result.output_text;
  else if(Array.isArray(result?.choices)) raw=result.choices.map(x=>x.message?.content||x.text||"").join("\n");
  else if(Array.isArray(result?.content)) raw=result.content.map(x=>x.text||"").join("\n");
  if(!raw) throw new Error("Cloudflare AI returned no text. Please try again.");
  const cleaned=raw.replace(/^```(?:json)?\s*/i,"").replace(/```\s*$/ ,"").trim();
  const decoded=cleaned.replace(/<think>[\s\S]*?<\/think>/gi,"").replace(/&#91;|&lbrack;/gi,"[").replace(/&#93;|&rbrack;/gi,"]").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").trim();
  try{return JSON.parse(decoded);}catch{
    const start=decoded.indexOf("{"),end=decoded.lastIndexOf("}");
    if(start>=0&&end>start){try{return JSON.parse(decoded.slice(start,end+1));}catch{}}
    return{answer:decoded,raw:decoded};
  }
}

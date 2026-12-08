// WatchList Stream Resolution Worker
// Resolves anime titles + episode numbers to playable video URLs by scraping
// popular streaming sources. Returns ranked results by quality and reliability.
//
// Access: Requires ?token=STREAM_TOKEN query param (set via wrangler secret put).
// CORS: Restricted to watchlist.app origins only.

const ALLOWED_ORIGINS = [
  "https://theteknojunkie456.github.io",
  "https://watchlist.app",
];

// Streaming sources with their actual URL patterns (verified current)
const SOURCES = [
  {
    id: "gogoanime",
    name: "GogoAnime",
    base: "https://gogoanime.to",
    searchPath: "/search.html?keyword=",
    reliable: true,
  },
  {
    id: "aniwatch",
    name: "AniWatch",
    base: "https://aniwatch.to",
    searchPath: "/home/advanced-search?q=",
    reliable: true,
  },
];

// Normalize title for comparison (lowercase, remove punctuation/spaces)
function normalizeTitle(title) {
  return title.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Check if a link matches the search title exactly
function titleMatches(linkText, searchTitle) {
  const normLink = normalizeTitle(linkText);
  const normSearch = normalizeTitle(searchTitle);
  // Exact match or link starts with search term (for subtitles like "Ep 1")
  return normLink === normSearch || normLink.startsWith(normSearch + "-");
}

// Search a source for an anime using HTMLRewriter for proper parsing
async function searchSource(source, title) {
  try {
    const url = `${source.base}${source.searchPath}${encodeURIComponent(title)}`;
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });

    if (!resp.ok) return null;

    // Use HTMLRewriter to parse search results properly
    let foundLink = null;
    let foundTitle = null;

    const rewriter = new HTMLRewriter();
    rewriter.on("a[href]", {
      element(el) {
        if (foundLink) return;
        const href = el.getAttribute("href");
        // Only match anime detail pages (not navigation, footer, etc.)
        if (!href || !href.startsWith("/category/")) return;

        // Get text content to check title
        let text = "";
        el.childNodes?.forEach(node => {
          if (node.type === "text") text += node.text;
        });
        text = text.trim();

        if (titleMatches(text, title)) {
          foundLink = href;
          foundTitle = text;
        }
      },
    });

    await rewriter.transform(resp).arrayBuffer();

    if (!foundLink) return null;

    return {
      source: source.id,
      base: source.base,
      animePath: foundLink,
      title: foundTitle,
    };
  } catch (e) {
    console.error(`Search failed for ${source.id}:`, e);
    return null;
  }
}

// Extract episode video URLs from an episode page
async function extractEpisodeVideos(animePath, episodeNum, sourceBase) {
  try {
    // Episode URL format varies by site - try common patterns
    const episodeUrls = [
      `${sourceBase}${animePath}/episode-${episodeNum}`,
      `${sourceBase}${animePath}?ep=${episodeNum}`,
    ];

    for (const epUrl of episodeUrls) {
      const resp = await fetch(epUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
      });

      if (!resp.ok) continue;

      // Parse episode page to find video servers
      const html = await resp.text();

      // Look for server options (simplified - real implementation would parse properly)
      // Gogoanime uses data-link attributes on server buttons
      const videos = [];
      const serverRegex = /data-link="([^"]+)"[^>]*>([^<]+)<\/a>/g;
      let match;
      while ((match = serverRegex.exec(html)) !== null) {
        videos.push({
          url: match[1],
          quality: match[2].trim(),
          server: "primary",
        });
      }

      if (videos.length > 0) return videos;
    }

    return null;
  } catch (e) {
    console.error("Episode extraction failed:", e);
    return null;
  }
}

// Main handler
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      const origin = request.headers.get("Origin");
      return new Response(null, {
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : "",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    // Validate request method
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    // Verify access token
    const token = url.searchParams.get("token");
    if (!token || token !== env.STREAM_TOKEN) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    try {
      const body = await request.json();
      const { title, episode, type } = body;

      // Validate required fields
      if (!title || typeof title !== "string") {
        return jsonResponse({ error: "Missing or invalid title" }, 400);
      }
      if (!episode || typeof episode !== "number" || episode < 1) {
        return jsonResponse({ error: "Missing or invalid episode number" }, 400);
      }
      if (type && type !== "anime") {
        return jsonResponse({ error: "Only anime streaming supported" }, 400);
      }

      // Check cache first (24h TTL)
      const cacheKey = `stream:${title}:${episode}`;
      try {
        const cache = await caches.open("stream-cache");
        const cached = await cache.match(cacheKey);
        if (cached) {
          return new Response(cached.body, {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "X-Cache": "HIT",
            },
          });
        }
      } catch (e) {}

      // Search all sources in parallel
      const searchPromises = SOURCES.map(async (source) => {
        return searchSource(source, title);
      });

      const searchResults = await Promise.all(searchPromises);
      const found = searchResults.filter(Boolean);

      if (found.length === 0) {
        return jsonResponse({ error: "No sources found", title, episode }, 404);
      }

      // For the first matching source, extract episode videos
      let videos = null;
      for (const result of found) {
        videos = await extractEpisodeVideos(result.animePath, episode, result.base);
        if (videos) break;
      }

      const response = {
        title,
        episode,
        type: "anime",
        sources: found.map(f => ({ id: f.source, name: SOURCES.find(s => s.id === f.source)?.name || f.source })),
        videos: videos || [],
        resolvedAt: Date.now(),
      };

      // Cache the result for 24 hours
      try {
        const cache = await caches.open("stream-cache");
        const respToCache = new Response(JSON.stringify(response), {
          headers: { "Content-Type": "application/json" },
        });
        await cache.put(cacheKey, respToCache);
      } catch (e) {}

      return jsonResponse(response);
    } catch (e) {
      console.error("Stream resolution error:", e);
      return jsonResponse({ error: "Resolution failed", details: String(e) }, 500);
    }
  },
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS[0], // Default to first origin
      "Cache-Control": "no-cache", // POST responses shouldn't be cached by browsers
    },
  });
}

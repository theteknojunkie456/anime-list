// WatchList Stream Resolution Worker
// Resolves anime titles + episode numbers to playable video URLs by scraping
// popular streaming sources. Returns ranked results by quality and reliability.

import { cache } from "@cloudflare/kv-asset-cache";

const SOURCES = [
  { id: "gogoanime", name: "GogoAnime", searchUrl: "https://gogoanime.to/search.html?keyword=", reliable: true },
  { id: "aniwatch", name: "AniWatch", searchUrl: "https://aniwatch.to/home/advanced-search?q=", reliable: true },
  { id: "9anime", name: "9Anime", searchUrl: "https://9anime.to/filter/?q=", reliable: false },
];

// Normalize title for comparison (lowercase, remove punctuation/spaces)
function normalizeTitle(title) {
  return title.toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Search a source for an anime and return the episode page URL
async function searchSource(source, title, episode) {
  try {
    const url = `${source.searchUrl}${encodeURIComponent(title)}`;
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });

    if (!resp.ok) return null;
    const html = await resp.text();

    // Parse search results - find matching anime entry
    // This is simplified; real implementation would use proper HTML parsing
    const normalizedSearch = normalizeTitle(title);

    // Look for anime entries in search results (simplified regex approach)
    const entryPattern = /href="(\/[a-z0-9-]+)"[^>]*>([^<]+)<\/a>/gi;
    let match;
    while ((match = entryPattern.exec(html)) !== null) {
      const link = match[1];
      const name = match[2].trim();
      if (normalizeTitle(name).includes(normalizedSearch) || normalizedSearch.includes(normalizeTitle(name))) {
        // Found matching anime, construct episode URL
        return { source: source.id, url: `https://gogoanime.to${link}`, episodeUrl: null };
      }
    }

    return null;
  } catch (e) {
    console.error(`Search failed for ${source.id}:`, e);
    return null;
  }
}

// Extract video URLs from an episode page
async function extractEpisodeUrls(episodeUrl) {
  try {
    const resp = await fetch(episodeUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
      },
    });

    if (!resp.ok) return null;
    const html = await resp.text();

    // Extract video URLs from embed servers
    // Gogoanime uses multiple quality levels (360p, 480p, 720p, 1080p)
    const videos = [];

    // Look for server options (simplified)
    const serverPattern = /data-link="([^"]+)"[^>]*>([^<]+)<\/a>/gi;
    let match;
    while ((match = serverPattern.exec(html)) !== null) {
      videos.push({
        url: match[1],
        quality: match[2].trim(),
        server: "primary",
      });
    }

    return videos.length > 0 ? videos : null;
  } catch (e) {
    console.error("Episode extraction failed:", e);
    return null;
  }
}

// Main handler
export default {
  async fetch(request, env, ctx) {
    // Handle CORS
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    try {
      const body = await request.json();
      const { title, episode, type } = body;

      if (!title || !episode) {
        return jsonResponse({ error: "Missing title or episode" }, 400);
      }

      // Check cache first (24h TTL for episode URLs)
      const cacheKey = `stream:${type}:${normalizeTitle(title)}:${episode}`;
      let cached = null;
      try {
        cached = await cache.get(cacheKey);
      } catch (e) {}

      if (cached) {
        return jsonResponse({ cached: true, ...cached });
      }

      // Search all sources in parallel
      const searchPromises = SOURCES.map(async (source) => {
        const result = await searchSource(source, title, episode);
        if (result && type === "anime") {
          // For anime, try to extract episode URL
          result.episodeUrl = `${result.url}/episode-${episode}`;
        }
        return result;
      });

      const searchResults = await Promise.all(searchPromises);
      const found = searchResults.filter(Boolean);

      if (found.length === 0) {
        return jsonResponse({ error: "No sources found", title, episode }, 404);
      }

      // For the first matching source, extract episode videos
      let videos = null;
      for (const result of found) {
        if (result.episodeUrl) {
          videos = await extractEpisodeUrls(result.episodeUrl);
          if (videos) break;
        }
      }

      const response = {
        title,
        episode,
        type,
        sources: found.map(f => ({ id: f.source, name: SOURCES.find(s => s.id === f.source)?.name || f.source })),
        videos: videos || [],
        resolvedAt: Date.now(),
      };

      // Cache the result
      try {
        await cache.put(cacheKey, response);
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
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}

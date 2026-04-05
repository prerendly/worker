/**
 * Prerendly Worker
 * Deploy this on your Cloudflare account to enable pre-rendering.
 *
 * Setup:
 *   1. Deploy this Worker to your Cloudflare account
 *   2. Add secret: PRERENDLY_API_KEY (from your Prerendly dashboard)
 *   3. Add Custom Domain: yourdomain.com
 */

// Bots that should receive pre-rendered HTML
const RENDER_BOTS = [
  // Search engines
  "googlebot", "google-inspectiontool", "adsbot-google",
  "bingbot", "bingpreview",
  "duckduckbot", "yandexbot", "baiduspider",
  "slurp", "sogou", "exabot", "ia_archiver", "amazonbot",
  // AI crawlers
  "oai-searchbot", "gptbot", "perplexitybot",
  "claudebot", "claude-web", "google-extended",
  "youbot", "cohere-ai", "applebot",
  "meta-externalagent", "grok",
  // Social previews
  "facebookexternalhit", "twitterbot", "linkedinbot",
  "whatsapp", "slackbot", "discordbot", "telegrambot",
];

// Static files — never prerender these
const STATIC = /\.(js|mjs|css|png|jpg|jpeg|gif|webp|svg|ico|woff|woff2|ttf|eot|map|json|xml|txt|pdf|zip)(\?.*)?$/i;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    // Only intercept GET requests
    if (req.method !== "GET") return fetch(req);

    // Skip static assets
    if (STATIC.test(url.pathname)) return fetch(req);

    // Skip non-HTML requests
    const accept = req.headers.get("accept") || "";
    if (accept && !accept.includes("text/html") && !accept.includes("*/*")) {
      return fetch(req);
    }

    // Bot detection — Cloudflare verified bots first, then UA matching
    const ua = (req.headers.get("user-agent") || "").toLowerCase();
    const isVerifiedBot = req.cf?.botManagement?.verifiedBot === true;
    const isKnownBot = RENDER_BOTS.some(bot => ua.includes(bot));

    // Not a bot — pass through to origin instantly
    if (!isVerifiedBot && !isKnownBot) return fetch(req);

    // No API key configured — pass through
    if (!env.PRERENDLY_API_KEY) return fetch(req);

    // Call Prerendly render API
    try {
      const response = await fetch("https://api.prerendly.com/render", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-prerendly-key": env.PRERENDLY_API_KEY,
          "x-bot-name": ua.slice(0, 64),
          "x-cf-connecting-ip": req.headers.get("cf-connecting-ip") || "",
        },
        body: JSON.stringify({ url: req.url }),
        signal: AbortSignal.timeout(28000),
      });

      // 304 = passthrough (quota exceeded, invalid key, any error)
      if (response.status === 304 || !response.ok) return fetch(req);

      // Return rendered HTML to the bot
      if (response.headers.get("content-type")?.includes("text/html")) {
        const html = await response.text();
        return new Response(html, {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "x-prerendly": "true",
            "x-prerendly-cache": response.headers.get("x-prerendly-cache") || "miss",
          },
        });
      }
    } catch (err) {
      // Any error — silently pass through to origin
      // The site never breaks
    }

    return fetch(req);
  },
};

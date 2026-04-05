const http = require("http");
const url = require("url");

// Read token from env on startup
const TOKEN = process.env.SEARXNG_TOKEN;
if (!TOKEN || TOKEN.trim() === "") {
  console.error("SEARXNG_TOKEN environment variable is missing or empty");
  process.exit(1);
}

const SEARXNG_HOST = "searxng";
const SEARXNG_PORT = 8080;

// Parse and validate token from request
function validateAuth(parsedUrl, cookies) {
  // Check cookie first (common case for browser sessions)
  if (cookies && cookies.searxng_auth === TOKEN) {
    return { valid: true, via: "cookie" };
  }

  // Fall back to query param (first visit, or Patronum API calls)
  if (parsedUrl.query && parsedUrl.query.token === TOKEN) {
    return { valid: true, via: "query" };
  }

  return { valid: false };
}

// Parse cookies from header
function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  const cookies = {};
  cookieHeader.split(";").forEach((cookie) => {
    const [name, value] = cookie.trim().split("=");
    if (name && value) {
      cookies[name] = decodeURIComponent(value);
    }
  });
  return cookies;
}

// Remove token from query string
function stripTokenFromQuery(query) {
  if (!query) return "";
  const params = new URLSearchParams(query);
  params.delete("token");
  const result = params.toString();
  return result ? "?" + result : "";
}

// Create server
const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  const query = parsedUrl.query;
  const cookies = parseCookies(req.headers.cookie);

  // Health check endpoint - no auth required
  if (pathname === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("OK");
    console.log(`${req.method} ${pathname} 200`);
    return;
  }

  // Validate auth
  const auth = validateAuth(parsedUrl, cookies);
  if (!auth.valid) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("Forbidden");
    console.log(`${req.method} ${pathname} 403`);
    return;
  }

  // Build path for proxied request (strip token from query)
  let proxyPath = pathname;
  if (auth.via === "query") {
    const queryWithoutToken = stripTokenFromQuery(url.format(parsedUrl).split("?")[1] || "");
    proxyPath = pathname + queryWithoutToken;
  } else {
    // If via cookie, keep query string as-is
    proxyPath = url.format(parsedUrl).replace(/^https?:\/\/[^\/]+/, "");
  }

  // Forward headers (copy all except Host and Connection)
  const forwardHeaders = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (key.toLowerCase() !== "host" && key.toLowerCase() !== "connection") {
      forwardHeaders[key] = value;
    }
  }
  forwardHeaders["Host"] = SEARXNG_HOST;

  // Make proxy request
  const proxyReq = http.request(
    {
      hostname: SEARXNG_HOST,
      port: SEARXNG_PORT,
      path: proxyPath,
      method: req.method,
      headers: forwardHeaders,
    },
    (proxyRes) => {
      // Set session cookie on first valid query param auth
      const responseHeaders = { ...proxyRes.headers };
      if (auth.via === "query") {
        responseHeaders["Set-Cookie"] = `searxng_auth=${TOKEN}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400`;
      }

      res.writeHead(proxyRes.statusCode, responseHeaders);
      proxyRes.pipe(res);

      // Log after response completes
      res.on("finish", () => {
        console.log(`${req.method} ${pathname} ${proxyRes.statusCode}`);
      });
    }
  );

  // Handle proxy request errors
  proxyReq.on("error", (err) => {
    console.error(`Proxy error: ${err.message}`);
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
      res.end("Bad Gateway");
    }
  });

  // Pipe request body through
  req.pipe(proxyReq);
});

// Handle server errors
server.on("error", (err) => {
  console.error(`Server error: ${err.message}`);
  process.exit(1);
});

server.listen(3000, () => {
  console.log("SearXNG gateway listening on port 3000");
  console.log("Auth token configured:", TOKEN.substring(0, 8) + "...");
});

# searxng-stack

Self-hosted SearXNG with an auth gateway. Blocks unauthenticated access while staying compatible with browser default search engine configuration.

## Architecture

```
Browser → Gateway (port 3000) → SearXNG (internal, port 8080)
```

- **Gateway** — Node.js reverse proxy. Validates a token from `?token=` query param or session cookie before forwarding to SearXNG. No external dependencies.
- **SearXNG** — not exposed publicly. Only reachable via the gateway.

## Setup

1. Generate a token:
   ```bash
   openssl rand -hex 32
   ```

2. Set it as an environment variable:
   ```bash
   export SEARXNG_TOKEN=your-token-here
   ```

3. Create config directories and add your `settings.yml`:
   ```bash
   mkdir -p /srv/searxng/config /srv/searxng/cache
   cp settings.yml /srv/searxng/config/
   ```

4. Deploy:
   ```bash
   docker compose up -d
   ```

## Auth

The gateway supports two auth methods:

- **Query param** (first visit): `https://your-domain.com/?token=<your-token>`
  - Sets a session cookie (`searxng_auth`) valid for 24 hours
  - Token is stripped before proxying — never reaches SearXNG logs
- **Cookie** (subsequent requests): automatic — CSS/JS/assets load without requiring the token in the URL

## Browser Search Engine

Set this as your default search engine:
```
https://your-domain.com/?q=%s&token=<your-token>
```

## Dokploy

When deploying via Dokploy:
- Point the domain at the `gateway` service, port `3000`
- Set `SEARXNG_TOKEN` as an environment variable in the compose config
- `sourceType: github`, point at this repo

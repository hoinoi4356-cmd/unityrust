# Admin monitoring

In Render, open your Node.js Web Service → Environment and add:
- ADMIN_PASSWORD: a unique, randomly generated password of at least 16 characters.
- ADMIN_SESSION_SECRET: a separate randomly generated secret of at least 32 characters.
- ADMIN_ORIGIN (optional): the exact HTTPS origin of the deployed site if different from RENDER_EXTERNAL_URL.

Do not commit these values or send them in chat. Save changes and deploy main. Open /admin at the actual service's domain. If missing, the panel returns HTTP 503 and does not expose any logs.

Monitoring includes a bounded 300-event recent-request log, current and previous 23 hourly intervals, response times, errors, rejected requests and admin authentication events. The log excludes health checks, raw URLs, query strings, bodies and credentials. It uses predefined route labels. Data is in memory and resets on process restart; no persistent audit archive or complete Render platform logs. The Security Center is a configuration checklist, not a vulnerability scanner or WAF. Dependency audit is listed as unverified. Login limit uses the direct peer address, which can be shared by several clients behind a reverse proxy.

Local tests: `node admin-test.js` starts temporary local Node instances with generated credentials and validates login, authorization, privacy, logout, and rate limits. This does not test the hosted Render service.


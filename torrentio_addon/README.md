# Local Torrentio-like Addon (Advanced Scaffold)

This is a small Express-based Stremio-style addon that aggregates torrent sources (YTS + apibay) and returns a Torrentio-compatible JSON stream response.

Quick start:

1. Install dependencies:

```bash
cd adm/torrentio_addon
npm install
```

2. Run the addon (defaults to port 4000):

```bash
PORT=4000 STREAMER_BASE="http://127.0.0.1:9999/api/stream" npm start
```

3. Add the manifest URL to your Stremio/Addons list or to the app's `DEFAULT_ADDONS`:

```
http://<machine-ip>:4000/manifest.json
```

Notes and advanced options:
- The addon accepts a `title` query param on the `/stream/:type/:id.json` endpoint to improve search results.
- `STREAMER_BASE` should point to a running torrent streamer (the project includes `torrent-streamer.js`) so clients can use `resolvedUrl` to play streams via HTTP.
- This scaffold aggregates public endpoints and is intended as a starting point. You can add more providers, improve IMDB→title resolution (TMDB/OMDB), and add Real-Debrid support.

# Deploy Kestrel Support to Render

This repository is configured as one Docker web service: Express serves the Vite-built React app and `/api` routes from the same origin. SQLite data is stored on a Render persistent disk at `/var/data`.

## Before deploying

1. Push this project folder to a GitHub repository.
2. In Google AI Studio, create a Gemini API key. Do not put the key in source code or commit a `.env` file.
3. In Render, choose **New + → Blueprint** and connect the GitHub repository containing `render.yaml`.
4. Review and create the service. When prompted for `GEMINI_API_KEY`, enter the API key as a secret.
5. Render generates `JWT_SECRET` from `render.yaml`; keep it secret and do not rotate it after users have created accounts unless you intend to invalidate existing sessions.
6. Wait for deployment, then open the `onrender.com` URL. Check `https://YOUR-SERVICE.onrender.com/api/health`; it should return `{"status":"ok","service":"kestrel-support"}`.

## Important

- The Render Blueprint uses a paid Starter web service and a 1 GB persistent disk so SQLite data survives redeploys. Check current Render pricing before creating it.
- The app needs a valid `GEMINI_API_KEY` for AI features.
- Do not deploy with the example placeholder key.
- The app currently uses a local SQLite database; keep the persistent disk mounted at `/var/data`.
- Run `npm install`, `npm run build`, and `npm test` locally before pushing if possible.

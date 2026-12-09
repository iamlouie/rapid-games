# Railway Deployment Guide

Your app is now ready for Railway deployment!

## What Was Configured

✅ **Procfile** - Tells Railway how to start your app
✅ **.railway.toml** - Railway configuration
✅ **vite.config.ts** - Frontend build output configured
✅ **package.json** - Already has build & start scripts configured

## Deployment Steps

### 1. Push to GitHub
```bash
git add .
git commit -m "Prepare for Railway deployment"
git push origin main
```

### 2. Deploy to Railway

Go to https://railway.app

**Option A: Connect GitHub (Recommended)**
1. Click "New Project" → "Deploy from GitHub repo"
2. Authorize Railway to access your GitHub
3. Select `rapidteam-games` repository
4. Railway auto-detects Node.js and deploys automatically ✨

**Option B: Use Railway CLI**
```bash
npm install -g @railway/cli
railway login
railway init
railway up
```

### 3. Set Environment Variables (if needed)
In Railway dashboard:
- Project Settings → Variables
- Add any environment variables your app needs
- PORT is automatically set by Railway

### 4. Get Your Public URL
Once deployed, Railway shows your app URL like:
```
https://your-app-name.railway.app
```

Share this URL with everyone to join games!

## How It Works

Railway will:
1. ✅ Install dependencies: `npm install`
2. ✅ Build frontend & server: `npm run build`
3. ✅ Start server: `npm start`
4. ✅ Serve frontend from `/dist` folder
5. ✅ API routes work at `/api/*`

## Verification Checklist

After deployment, verify:
- [ ] Home page loads at `https://your-app-name.railway.app`
- [ ] Can create a game session
- [ ] Can join a session with another browser/device
- [ ] Game works (audio plays, guessing works)
- [ ] Points tally correctly

## Troubleshooting

**App won't start?**
- Check Railway logs: Dashboard → Deployments → View Logs
- Verify `npm start` works locally: `npm run build && npm start`

**API calls fail (502/503)?**
- Check if backend is running in Railway logs
- Verify frontend is hitting correct API endpoint

**Audio not loading?**
- Check Network tab in browser DevTools
- Verify iTunes API works: open `/api/games` endpoint

**Sessions not persisting?**
- Sessions are stored in memory (server RAM)
- If server restarts, sessions reset
- For permanent persistence, add PostgreSQL (optional upgrade)

## Optional: Add PostgreSQL Database

To persist sessions even after server restarts:
1. Railway Dashboard → "New" → "Add Service" → "PostgreSQL"
2. Update `server/sessions.js` to use database instead of memory
3. Redeploy

Need help? Ask!

# Free Online Leaderboard Setup (Google OAuth + Google Sheets — \$0)

The **Personal** leaderboard tab works immediately in `localStorage` with zero setup.
To enable the **Online (Google)** leaderboard tab for free forever (no servers, no billing, no credit card):

## Step 1: Create the Google Sheet & Apps Script Backend (2 mins)
1. Go to [sheets.new](https://sheets.new) to create a new Google Sheet (e.g. `AC130 Overwatch Leaderboard`).
2. In the menu, click **Extensions → Apps Script**.
3. Delete the placeholder code in `Code.gs` and paste the entire contents of `google-apps-script/Code.gs` from this repo.
4. *(Wait to paste `GOOGLE_CLIENT_ID` from Step 2, or paste it right after Step 2.)*

## Step 2: Create a Free Google OAuth 2.0 Web Client ID (2 mins)
1. Open [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials) (free tier, no billing needed).
2. Create or select a project → **OAuth consent screen** → choose **External** → fill in App Name (`AC-130H Overwatch`) and your email → Save.
3. Go to **Credentials → + Create Credentials → OAuth client ID** → Application type: **Web application**.
4. Under **Authorized JavaScript origins**, add every origin where you host/test the game, e.g.:
   - `http://localhost:8000` (local dev)
   - `https://yourdomain.com` (your personal site where prod `dist` lives)
5. Copy the generated **Client ID** (`xxxx.apps.googleusercontent.com`).

## Step 3: Deploy the Apps Script Web App (1 min)
1. Back in Apps Script `Code.gs`, paste your **Client ID** into `GOOGLE_CLIENT_ID`.
2. Click **Deploy → New deployment → Select type: Web app**:
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
3. Authorize the sheet permission prompt and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

## Step 4: Connect the Game
Paste both values into `src/constants.js`:
```js
export const LEADERBOARD_CONFIG = {
  googleClientId: 'YOUR_CLIENT_ID.apps.googleusercontent.com',
  appsScriptUrl: 'https://script.google.com/macros/s/YOUR_DEPLOY_ID/exec'
};
```
*(You can also test them live right inside the game's **Leaderboard (`L`) → ONLINE → SETUP** panel before committing them to `src/constants.js`!)*

## Release Version Tracking
Every score row stores `APP_VERSION` from `src/constants.js` (currently `'0.5.0'`). Whenever you change Arcade scoring rules in the future, just bump `APP_VERSION` (e.g. `'0.6.0'`), and players can switch between versions or view `ALL VERSIONS` right in the Leaderboard window.

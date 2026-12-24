# 5-Minute Setup & Deployment Guide

This **Clinic Staff Attendance System** runs at **₹0/month** using a static frontend on Vercel and Google Sheets + Google Apps Script + Google Drive as the backend.

---

## Part 1: Deploy Backend on Personal Gmail (For Testing)

1. **Create a new Google Sheet**
   - Sign in to your personal Google account and open [Google Sheets](https://sheets.google.com).
   - Create a **Blank spreadsheet** and name it (e.g., `Clinic Attendance Database`).

2. **Add the Apps Script Code**
   - In the spreadsheet menu, click **Extensions → Apps Script**.
   - Delete any existing code inside `Code.gs`.
   - Copy the entire contents of `google-apps-script/Code.gs` and paste it into `Code.gs`.
   - Click **Save** (`Ctrl+S` / `Cmd+S`).

3. **Run the 1-Click Initializer**
   - In the Apps Script toolbar, select `setupClinicAttendance` from the function dropdown and click **Run**.
   - Click **Review permissions** → choose your Google account → click **Advanced** → **Go to <Project Name> (unsafe)** → **Allow**.
   - Wait a few seconds for execution to complete. This automatically creates:
     - All **5 tabs** (`Settings`, `Staff`, `Daily_Logs`, `Leave_Requests`, `Monthly_Summary`) with formatted headers.
     - A Google Drive folder named **`Clinic_Attendance_Selfies`** (its ID is saved in `Settings`).
     - **3 sample active staff** (`STF001`, `STF002`, `STF003`) with no PIN for immediate testing.
     - **3 automated IST triggers** (10:45 AM morning summary, 9:30 PM missed punch-out check, Sunday 2:15 AM old selfie cleanup).

4. **Deploy as Web App**
   - In Apps Script, click **Deploy → New deployment**.
   - Click the gear icon next to *Select type* and choose **Web app**.
   - Set:
     - **Description**: `v1`
     - **Execute as**: `Me`
     - **Who has access**: `Anyone`
   - Click **Deploy** and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

> **Note:** Default `GPS_Test_Mode` is `ON` and default `Admin_Passcode` is `123456`. You can test punches from anywhere while still seeing actual GPS coordinates and distance logged!

---

## Part 2: Connect Frontend & Deploy to Vercel

1. **Connect `APPS_SCRIPT_URL`**
   - Open `config.js` in this repository.
   - Paste your copied Web App URL into `APPS_SCRIPT_URL`:
     ```js
     const APPS_SCRIPT_URL = "https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec";
     ```
   - Save and commit your changes.

2. **Push to GitHub**
   - Create a new GitHub repository (public or private).
   - Push this folder:
     ```bash
     git add .
     git commit -m "Configure Clinic Staff Attendance app"
     git branch -M main
     git remote add origin https://github.com/<your-username>/<your-repo>.git
     git push -u origin main
     ```

3. **Deploy to Vercel (Free Hobby Plan)**
   - Go to [vercel.com](https://vercel.com) → **Add New → Project** → import your GitHub repository.
   - Leave **Framework Preset** as `Other` (no build command or output directory needed—it is pure static HTML/JS).
   - Click **Deploy**.
   - Open your live `https://<project>.vercel.app` URL on a mobile phone (HTTPS is required for GPS and live camera access).

4. **Verify & Test**
   - Open **Tab 1 (Attendance)** → select `STF001` → allow GPS & Front Camera → capture live selfie → **Punch In**.
   - Open **Tab 3 (Admin Panel)** → enter default passcode `123456` → verify live KPIs, selfie link, leave approvals, and monthly CSV export.

---

## Part 3: Migrate to the Clinic's Official Gmail Later

When ready to hand over or move to the clinic's official Google account:

1. **Set Up the Sheet on the Clinic's Gmail**
   - Log into the clinic's official Gmail account, create a new Google Sheet, paste `google-apps-script/Code.gs`, and run `setupClinicAttendance()` once.
   - Deploy as a **Web app** (`Execute as: Me`, `Who has access: Anyone`) and copy the new Web App URL.

2. **Configure White-Label & Security Settings**
   - In the new Google Sheet's `Settings` tab (or via the Admin Panel):
     - Update **`Clinic_Title`** to the clinic's display name.
     - Update **`Admin_Email`** to the clinic admin's email address (required for morning summary, leave alerts, and missed punch-out emails).
     - Change **`Admin_Passcode`** from `123456` to a private passcode.
   - In the `Staff` tab, replace the 3 sample rows (`STF001`–`STF003`) with actual clinic staff (optionally add `Optional_PIN` or `Custom_Shift_Start`).

3. **Point Frontend to the Clinic Backend**
   - Replace `APPS_SCRIPT_URL` in `config.js` with the clinic's new Web App URL and push to GitHub (Vercel redeploys automatically in ~15 seconds).

4. **5-Second On-Site GPS Lock**
   - Stand inside the clinic reception with the admin's phone.
   - Open the **Admin Panel → Clinic Settings & Quick Controls**.
   - Tap **`Set Current Location as Clinic GPS`** (captures exact clinic coordinates).
   - Flip **`GPS Test Mode`** to **`OFF`** so staff must be within `Allowed_Radius_Meters` (default `100m`) to punch in/out.

---

## Updating `Code.gs` After Deployment

Whenever you edit `Code.gs` in Apps Script, remember that saving alone does not update the live Web App URL:
- Click **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy**.

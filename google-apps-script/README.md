# Google Calendar bridge for My Planner (Apps Script)

This is a personal-workaround integration that avoids creating an OAuth client in Google Cloud Console. Each person who uses this bridge must deploy their own Apps Script web app and authorize Calendar access in their own Google account.

## 1. Create the script

1. Open https://script.google.com/home/start while signed in to the Google account whose calendar should receive tasks.
2. In the editor, open the default `Code.gs` file.
3. Replace its contents with the code from this repository file: `google-apps-script/Code.gs`.
4. Save the project with the name `My Planner Calendar`.

## 2. Deploy it

1. Click **Deploy** → **New deployment**.
2. Click the gear icon and choose **Web app**.
3. Set **Execute as** to **User accessing the web app**.
4. Set access to **Anyone with Google account** (or the closest equivalent offered by the interface).
5. Click **Deploy** and complete Google's permission prompt for Google Calendar.
6. Copy the web app URL ending in `/exec`.

## 3. Connect it in My Planner

1. Open My Planner and go to **Calendar**.
2. Click **Подключить Google Calendar**.
3. Paste the web app URL ending in `/exec`.
4. The script opens in a new tab. Confirm the Google Calendar permission if Google asks.
5. Return to My Planner and choose **Перенести все задачи** or **Перенести задачи дня**.

The bridge creates events in the default calendar. Repeated transfers update the existing event for a task instead of creating another one. Event duration is currently 30 minutes.

## Notes and limitations

- This is a personal prototype workaround, not a scalable multi-user SaaS integration: each planner user must deploy their own script.
- The Google account used to authorize the Apps Script is the calendar account receiving events; it can be different from the email used to sign in to My Planner.
- The bridge currently transfers tasks from My Planner to Google Calendar only. Changes made directly in Google Calendar do not sync back.
- Disconnecting in My Planner removes the saved script URL from this browser; it does not delete existing calendar events or revoke Google's permission. Revoke access from the Google Account security settings if needed.

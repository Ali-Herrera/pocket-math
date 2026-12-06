# Google Sheets sync setup

One-time, ~5 minutes. No Google Cloud project needed.

1. Create a new Google Sheet (any name, e.g. "Budget data").
2. **Extensions → Apps Script.** Delete the sample code and paste all of [`apps-script/Code.gs`](../apps-script/Code.gs). Save.
3. **Deploy → New deployment → Select type: Web app.**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Click Deploy, approve the permission prompt (Advanced → Go to project).
4. Copy the **Web app URL** (ends in `/exec`).
5. In the budget app, open **📊 Google Sheet sync** in the header, paste the URL, click **Save & Test**.
6. Your partner does step 5 with the same URL. Both devices now share one budget.

The Sheet gets two tabs: `Data` (the app's saved state, don't edit) and `Expenses` (readable list of every daily expense; pivot or chart it freely).

## Notes
- **The URL is the password.** Anyone with it can read and overwrite your budget. Don't share it publicly.
- Changing the script later: Deploy → Manage deployments → edit → New version (the URL stays the same).
- If both devices change data before syncing, the app asks which version to keep.
- Local saving (browser, optional file) keeps working if the Sheet is unreachable.

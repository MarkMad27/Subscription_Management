# Duekeeper

Track the subscriptions your household pays for, from streaming and software to insurance and the gym, in one private place. It runs as a website and installs on phones from the browser.

## What it does

- **Dashboard**: active and free subscriptions, monthly and annual cost, budget, the next 30 days, free trials, price rises, and spending by payee, category, user and payment method for this month or an earlier one.
- **Type and category**: every expense is discretionary or non-discretionary, with a category below that, and one filter for the whole app.
- **Focus on discretionary spending**: the app opens on it. Home, car, health and life insurance, mobile phone plan, home internet and home security monitoring are ready-made categories under Non-discretionary. Rent and utilities are turned away for now, also in imports. Set `BLOCK_RENT_AND_UTILITIES` to `false` in `shared/blocked.ts` to allow them.
- **Renewals**: everything that is due, grouped by week and month. Bills you pay by hand stay listed until marked paid.
- **Calendar**: a month view, plus a private link that keeps Apple Calendar, Google Calendar or Outlook up to date.
- **Expenses**: add by hand, or import `.xlsx` and `.csv` files with a review step.
- **Reports**: any period, downloaded as Excel, PDF or CSV, as a whole or one section at a time.
- **Households**: several people, each with their own sign-in, as owner, editor or viewer. Someone can belong to more than one household, for example a shared one and a personal one. Invitations open in your own email, WhatsApp or messages app, ready to send. **Tell a friend**, in the menu on your name, shares the app itself without giving access to your household.
- **Calendar reminders**: add a repeating reminder for any expense to the calendar on an iPhone or Android phone.
- **Tour**: a walk through the two types and the six pages, each with a small example, offered on the first visit and available again from the menu on your name.
- **Notifications**: phone and browser notifications before a renewal, on the days you choose.
- 20 currencies, converted with daily reference rates from [Frankfurter](https://frankfurter.dev).

## Try it on your computer

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
npm install
npm run dev
```

Open <http://localhost:3000>. Data is kept in a local `.data` folder, so there is no database to install.

## Put it online

You need a Postgres database and a place to run the app. These two have free plans:

1. Create a project at [Neon](https://neon.com) and copy its connection string.
2. At [Render](https://render.com), choose **New > Blueprint**, pick this repository, and paste the connection string when asked for `DATABASE_URL`.
3. When it is running, open the service's **Environment** page, copy `APP_ENCRYPTION_KEY`, and keep it somewhere safe such as a password manager. **If this key is lost, nobody can read the stored data again.**

If you move to another service with the same database, copy `APP_ENCRYPTION_KEY` over as well. The app will not start with a different key.

On Render's free plan the app goes to sleep after 15 minutes without visitors. The next visit takes about a minute, and notifications are not sent while it sleeps. A paid instance avoids both. Calendar reminders do not depend on this.

Run a single instance. Live updates are passed along inside one process.

| Setting | Meaning |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. Required in production. |
| `APP_ENCRYPTION_KEY` | At least 32 characters. Required in production. |
| `TRUST_PROXY` | How many proxies sit in front of the app. Used to limit sign-in attempts per visitor. |
| `PUSH_CONTACT` | `mailto:` address that browser push services can contact. |
| `PORT` | Defaults to 3000. |

## Use it on a phone

- **iPhone**: open the site in Safari, tap Share, then Add to Home Screen.
- **Android**: open it in Chrome, open the menu, then Add to Home screen.

Then turn on notifications under **Household**. On iPhone this only works from the installed app.

## Privacy and encryption

- Every household has its own random AES-256-GCM key. Names, prices, notes, settings and activity are encrypted with it before they reach the database.
- Household keys are themselves encrypted with `APP_ENCRYPTION_KEY`, which is never stored in the database. A leaked database or backup is unreadable without it.
- Names and email addresses of accounts are encrypted too. Passwords are hashed with scrypt.
- This is **not end-to-end encryption**. The running server decrypts data to serve it, and to build calendar feeds and reminders, so whoever controls the server and its key could read it.
- The database still shows how many households, members and expenses exist, and when things changed.
- No user data belongs in this Git repository. It holds only code.

There is no password reset by email. Each person gets a one-time recovery code when signing up.

## For developers

| Path | Contents |
| --- | --- |
| `shared/` | Billing schedules, import and export, calendar files, data types |
| `server/` | API, encryption, database, live updates, reminders |
| `src/` | The React app |
| `tests/` | `npm test` |

`npm run build:preview` makes a single HTML file that runs on sample data.

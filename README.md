# Maligai · மளிகை

Our family grocery list: a phone app (PWA) for Amma, Appa and Jan.

- **Shop**: tick items off at the shop. A live progress ring shows what's left, and **Add bill** saves the total.
- **List**: the monthly list (English + Tamil names, quantity, section, note), plus "only this time" extras.
- **Bills**: how the bill changes after each shop, with a month-by-month chart.
- **Mid-shop changes**: if someone edits the list while Appa is shopping, his phone buzzes, chimes and shows
  a yellow "Amma changed the list" card, with **NEW** / **CHANGED** tags on the items.
- Works on Android and iPhone, installs to the home screen, and works offline (changes sync when back online).

No build step: plain HTML/CSS/JS, hosted on GitHub Pages, with data in Firebase Firestore (free plan).

## Setup

1. **Firestore**: Firebase console → *Build → Firestore Database → Create database*
   (location `asia-south1 (Mumbai)`, production mode). Then open the **Rules** tab, paste
   [`firestore.rules`](firestore.rules), and **Publish**.
2. **Web config**: *Project settings → Your apps → Add app → Web (</>)*. Copy the
   `firebaseConfig` values into [`js/firebase-config.js`](js/firebase-config.js).
   These values are not secret.
3. Open the site, tap **Create our family list**, then send the link to family from the app.

Until step 2 is done, the app runs in **demo mode**, which saves data only on that phone.

## Privacy

Each family's data sits under a random 24-character key that is only in the family link
(`…/?k=XXXX`). The key is never in this repo. Anyone with the link can view and edit, so share it
only with family.

## Files

| Path | What |
|---|---|
| `index.html`, `styles.css` | page and design |
| `js/app.js` | screens and logic |
| `js/store.js` | data layer (Firestore, or local demo mode) |
| `js/seed.js` | people, sections and the starting 38-item list |
| `sw.js` | offline cache. Bump `VERSION` on each deploy. |
| `vendor/firebase.js` | bundled Firebase SDK (app + firestore, v13) |
| `fonts/` | Plus Jakarta Sans + Noto Sans Tamil, self-hosted |

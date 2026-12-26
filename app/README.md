# The apps

**iPad and iPhone:** the website's files inside a small [Capacitor](https://capacitorjs.com) app, so it works offline. `build.js` copies them in; `ios/App/App/Notebook.swift` does what a web page can't (Save sheet, printing, Google sign-in). A new version of the site reaches the app only with a new App Store version.
**Windows:** the Microsoft Store app opens the website, so it is always up to date.

Texts and pictures for both listings: [`store/`](store/listing.md).

## App Store

Once:

1. [Join the Apple Developer Program](https://developer.apple.com/programs/enroll/) ($99 a year).
2. [Register the identifier](https://developer.apple.com/account/resources/identifiers/add/bundleId) `io.github.sophialiuhk2007.lecturenotebook` (App IDs, App; no capabilities).
3. [App Store Connect](https://appstoreconnect.apple.com/apps): **＋ → New App**, iOS, that identifier. The name must be free on the App Store.
4. App Store Connect → **Users and Access → Integrations → Team Keys**: make a key with the **Admin** role (signing needs it) and download the `.p8` file.
5. GitHub → [**Settings → Secrets → Actions**](https://github.com/sophialiuhk2007/lecture-notebook/settings/secrets/actions), four secrets. Never put them in a file or a message.

   | Secret | What |
   |---|---|
   | `APPLE_TEAM_ID` | [Membership details](https://developer.apple.com/account#MembershipDetailsCard) |
   | `ASC_KEY_ID`, `ASC_ISSUER_ID` | Beside the key |
   | `ASC_KEY` | The whole text of the `.p8` file |

Each version:

1. GitHub → [**Actions → App Store app → Run workflow**](https://github.com/sophialiuhk2007/lecture-notebook/actions/workflows/app.yml), with the version. It builds, tests and sends it to TestFlight.
2. Try it on your iPad with [TestFlight](https://apps.apple.com/app/testflight/id899247664).
3. In App Store Connect, pick the build, fill in the listing, **Submit for Review**.

## Microsoft Store

1. [Register as an individual developer](https://storedeveloper.microsoft.com) (free).
2. [Partner Center](https://partner.microsoft.com/dashboard/home) → **Apps and games → New product → MSIX or PWA app**, reserve the name.
3. **Product management → Product identity**: three values to copy.
4. [PWABuilder](https://www.pwabuilder.com): enter `https://sophialiuhk2007.github.io/lecture-notebook/` → **Package for stores → Windows**, paste the values, download.
5. Upload both bundles from the `.zip` in Partner Center, add the listing, submit.

Repeat 4 and 5 only when `manifest.webmanifest` changes.

## Google Drive in the iPad app

Google refuses its website sign-in inside apps, so the app needs an ID of its own. In the **same** [Google Cloud project](https://console.cloud.google.com/apis/credentials) as the website's (or the app won't see the same backups): **Create credentials → OAuth client ID → iOS**, bundle ID `io.github.sophialiuhk2007.lecturenotebook`. Put it in [`config.js`](config.js). Until then the app shows no Drive.

Harvard's AI needs the current [`relay/huit-relay.js`](../relay/huit-relay.js) deployed to Cloudflare again, since it now also lets the app in.

## On a Mac

`npm install && npm run build` (Node 22 or later), then open `ios/App/App.xcodeproj` in Xcode 26. `check.sh` runs the simulator check that GitHub runs.

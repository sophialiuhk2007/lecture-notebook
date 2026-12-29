# Lecture Notebook

A notebook for math and statistics lectures. It operates in your browser. You do not install it or make an account.

**[Open the notebook](https://sophialiuhk2007.github.io/lecture-notebook/)** · **[User guide](https://sophialiuhk2007.github.io/lecture-notebook/guide.html)**

## Functions

| Function | Use |
|---|---|
| **Math** | Type `$`, then LaTeX or a short form: `sum_(i=1)^n x_i`. |
| **Blocks** | Start a line with `def:`, `thm:`, `pf:` or `ex:`. |
| **Handwriting** | Write with a pen or a mouse. |
| **PDFs** | Read, highlight and draw adjacent to your notes. |
| **Comments** | Write in the margin. **After class** shows your marks and questions. |
| **Recall** | Make a short sheet for each lecture. Then do a test on it. |
| **Export** | Make a PDF, or LaTeX for Overleaf. |
| **AI** (optional) | Get an explanation, a proof check or typed notes from handwriting. |

## Your notes

**CAUTION: Your notes are in your browser only. If you clear the site data, you delete them.**

To keep a copy, open **⋯ → Settings**:

- **Sign in with Google** keeps the same notes on all your devices. The copy is in your Google Drive. PDFs do not sync.
- **Save file** makes a `.zip` file, or more than one for a large notebook. **Restore file** opens them. Select all the files together.

After the first visit, the notebook also opens without a connection. On an iPad, tap **Share → Add to Home Screen** to use it as an app.

## AI

1. Open **⋯ → Settings**.
2. Select Claude, OpenAI or Harvard OpenAI.
3. Get a key. Settings shows the steps.
4. Paste the key and click **Connect**.

You pay Claude or OpenAI for API use. A Claude or ChatGPT subscription does not work here. Harvard users can get a free key from the [HUIT API Portal](https://portal.apis.huit.harvard.edu/). Paste the **Key**, not the Secret.

## Hosting your own copy

Put these files on a web host. For GitHub Pages, open **Settings → Pages** and deploy from `main` / root. Then replace the values in [`config.js`](config.js) with your own. All of them are optional.

<details>
<summary><b>Google Drive sign-in</b>: <code>googleClientId</code></summary>

1. Make a project in the [Google Cloud console](https://console.cloud.google.com/).
2. In **APIs & Services → Library**, enable the **Google Drive API**.
3. In **OAuth consent screen**, make an *External* app. Add the scope `.../auth/drive.file`.
4. In **Audience**, click **Publish app**. If you do not, only the accounts in **Test users** can sign in. This scope does not need a security review.
5. In **Credentials**, make an **OAuth client ID** of type *Web application*.
6. In **Authorized JavaScript origins**, add your site: `https://sophialiuhk2007.github.io`. Do not add a path or a `/` at the end.
7. Put the client ID in `config.js`.

Google can take some hours to apply a change.

If you cannot sign in, find the error code on the Google page:

| Code | Solution |
|---|---|
| `origin_mismatch` | Correct the address in step 6. |
| `access_denied` | Publish the app, or add your account to **Test users**. |
| `admin_policy_enforced` | Your school or company blocks the app. Use a personal account. |
| `invalid_client`, `unauthorized_client` | Correct the client ID or its type. |
| Drive API "has not been used" | Do step 2 again in the same project. |

If the sign-in window does not open, permit pop-ups for the site.

</details>

<details>
<summary><b>Harvard relay</b>: <code>harvardRelay</code></summary>

Harvard does not accept calls from web pages. [`relay/huit-relay.js`](relay/huit-relay.js) sends them to Harvard for you. It does not keep data.

1. Make a free [Cloudflare account](https://dash.cloudflare.com/sign-up).
2. In **Workers & Pages**, make a Worker and deploy it.
3. Click **Edit code** and paste `relay/huit-relay.js`.
4. Add the address of your site to `ALLOWED_ORIGINS`. Then deploy again.
5. In `config.js`, set `harvardRelay` to `https://<your-worker>.workers.dev/comdev`. For the paid Harvard product, use `/direct`.

</details>

<details>
<summary><b>tldraw pen</b>: <code>tldrawKey</code></summary>

With a [licence key](https://tldraw.dev/get-a-license/plans), you draw with [tldraw](https://tldraw.dev). Without a key, or after it expires, you draw with the notebook's own pen. You do not lose drawings. All visitors can read the key.

On `localhost`, set `tldraw: true` instead. `tools/tldraw/` builds the files in `vendor/tldraw/`.

</details>

## Apps

[`app/`](app/README.md) has the steps for the App Store and the Microsoft Store. If the notebook sends data to a new location, update [`privacy.html`](privacy.html).

## Credits

[KaTeX](https://katex.org) (MIT) · [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0) · [EmbedPDF](https://www.embedpdf.com) (MIT) · [PDFium](https://pdfium.googlesource.com/pdfium/) (BSD-3-Clause) · [highlight.js](https://highlightjs.org) (BSD-3-Clause) · [JSZip](https://stuk.github.io/jszip/) (MIT or GPLv3) · [$1 recognizer](https://depts.washington.edu/acelab/proj/dollar/index.html) (New BSD) · [perfect-freehand](https://github.com/steveruizok/perfect-freehand) (MIT) · [tldraw](https://github.com/tldraw/tldraw) ([tldraw licence](vendor/tldraw/LICENSE.md)) · IBM Plex and Source Serif (SIL Open Font License)

Optional: [PDF-OS](https://x.com/nebhron) by @nebhron opens PDFs if its files are in `pdfos/`. This repository does not include them.

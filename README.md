# Forever Guide site

The landing page for Forever Guide, a free addon for World of Warcraft: Forever from @wowforeverguide.
Plain HTML, CSS and a little vanilla JS. No framework, no build step, and no third party requests
(fonts and icons are self hosted; the privacy page promises that, so keep it true).

It is served by GitHub Pages from the repository root under a sub path, so every link and asset path is relative.

## Files

- `index.html` the landing page (hero with the in game panel mock, tagline, benefits, steps, numbers, install, questions)
- `privacy.html`, `terms.html` short legal pages
- `404.html` branded not found page; works out the site root at runtime because GitHub serves it at any missing path
- `assets/css/site.css` all styles (values follow the landing page design skill: type scale, spacing table, radius, one easing)
- `assets/js/site.js` menu, scroll reveals, word by word tagline, questions accordion, current section in the nav
- `assets/fonts/` Geist and Geist Mono variable woff2 (from the `geist` npm package, SIL Open Font License)
- `assets/favicon.svg`, `assets/apple-touch-icon.png` the gold path mark
- `assets/og.png` the 1200x630 share image, rendered from `assets/og.html`
- `download/ForeverGuide-<version>.zip` the addon, made by `scripts/pack`
- `.nojekyll` tells GitHub Pages to serve the files as they are

## Preview

```sh
python3 -m http.server -d . 4321
```

Then open http://127.0.0.1:4321/. Add `?static=1` to show every scroll reveal at once (for screenshots).

## Refresh the download

```sh
scripts/pack            # packs the committed addon from ~/projects/forever-guide-addon
```

If the version changes, update the zip file name in `index.html` (four download links) and in the copy
("Version 0.1" in the hero).

## Refresh the share image

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
  --force-device-scale-factor=1 --window-size=1200,630 \
  --screenshot="$PWD/assets/og.png" "file://$PWD/assets/og.html"
```

## Where the name appears

"Forever Guide" is a working name. To rename, search for `Forever Guide` (and `ForeverGuide` for the zip and folder):

- `index.html`: title, meta description and Open Graph/Twitter tags, nav brand, hero sub, tagline, problem answer,
  questions (also in the JSON-LD block), footer brand and trademark line
- `privacy.html`, `terms.html`, `404.html`: titles, nav brand, body, footer
- `assets/og.html` (then re-render `assets/og.png`)
- the panel mock's title "WoW Forever Guide" in `index.html` and `assets/og.html` is the addon's own in game title

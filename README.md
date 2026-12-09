# mymusicbook
Static music lesson book for dated notes and YouTube links, shown with embedded
video previews.

Lessons are saved in the current browser's local storage. Use **Export JSON** to
back them up, then **Import JSON** on another device or browser to transfer them.
Importing replaces the lessons currently saved in that browser.
**Share JSON via WhatsApp** copies the backup JSON and opens WhatsApp with a
short prompt; choose a chat and paste the JSON into the message.

The app is static and has no server-side storage or account sync. Different
browsers and devices keep separate data unless you transfer a backup.

## Appearance

Tailwind utilities provide the layout and responsive styling. Shared colors,
radii, and shadows are defined in the `appearance` object at the top of
`app.js`; changing those values updates the interface automatically. The
matching CSS custom-property fallbacks are in `style.css` for components that
need small custom styles such as inputs and buttons.

## Publish with GitHub Pages

The site entry point is `index.html` in the repository root. To publish it,
open the repository's **Settings → Pages**, choose **Deploy from a branch**,
select the `main` branch and `/ (root)` folder, then save. GitHub will show the
public site URL in the Pages settings when deployment is ready.

# emaanheidari.com

A static page with no build step.

- `index.html`: the page and every entry in the log
- `style.css`: how it looks, in light and dark
- `tabs.js`: the All / Experience / Projects / Research tabs and their animation
- `blackhole/`: the picture beside the page (`main.js` says what each file does)

To preview it, run `python3 -m http.server` here and open <http://localhost:8000>. The picture does not load when `index.html` is opened straight from disk, because browsers only load JavaScript modules from a server.

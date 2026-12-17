"""Give every page the same head, navigation and footer.

Usage: python3 scripts/restyle_shell.py   (run from the site root; idempotent)
"""
import pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
NAV_ITEMS = [
    ("questions.html", "Questions"),
    ("animations.html", "Animations"),
    ("programs.html", "Programs"),
    ("steering.html", "Spatial patterns"),
    ("3d-scenes-and-photographs.html", "3D and photos"),
    ("results.html", "Results"),
]
# pages that belong under a navigation item
PARENT = {"steering-gallery.html": "steering.html", "inverse-programs.html": "programs.html",
          "hard-questions.html": "questions.html"}
# every stylesheet except the animation player's own two files is replaced by pp.css
KEEP_CSS = ("pp-anim.css", "animations.css")
FOOTER = ('<footer><div class="wrap wide">PixelProof · '
          '<a href="THIRD_PARTY_NOTICES.md">Credits and asset notices</a></div></footer>')
# Google Analytics 4 (stream: https://loganbolton.github.io/), added to every page except redirects
GA_ID = "G-20MSJ79173"
GA_TAG = f"""<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id={GA_ID}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){{dataLayer.push(arguments);}}
  gtag('js', new Date());
  gtag('config', '{GA_ID}');
</script>"""


def nav(page):
    current = PARENT.get(page, page)
    links = "".join(
        f'<a href="{href}"{" aria-current=\"page\"" if href == current else ""}>{label}</a>'
        for href, label in NAV_ITEMS)
    return ('<nav class="nav" aria-label="Main navigation"><div class="wrap wide">'
            f'<a class="name" href="index.html">PixelProof</a>{links}</div></nav>')


for path in sorted(ROOT.glob("*.html")):
    s = path.read_text()
    # stylesheets: drop the old shell layers and web fonts, keep component files, add pp.css last
    def keep(m):
        href = m.group(1)
        name = href.split("/")[-1].split("?")[0]
        if "fonts.googleapis" in href or "fonts.gstatic" in href or href.startswith("http"):
            return ""  # web fonts, and canonical links to the review-period site
        if href.endswith(".svg") or "icon" in m.group(0):
            return m.group(0)
        if name.endswith(".css") and name not in KEEP_CSS:
            return ""
        return f'<link rel="stylesheet" href="{href.split("?")[0]}">'
    s = re.sub(r'<link\b[^>]*?href="([^"]+)"[^>]*?>', keep, s, flags=re.S)
    s = re.sub(r'<meta property="og:url"[^>]*>\s*', "", s)
    s = re.sub(r'(src="static/js/[^"?]+)\?v=[0-9a-f]+', r"\1", s)
    s = s.replace("</head>", '<link rel="stylesheet" href="static/css/pp.css">\n</head>', 1)
    if GA_ID not in s and 'http-equiv="refresh"' not in s:
        s = re.sub(r'(<meta charset="utf-8"\s*/?>)', lambda m: m.group(1) + "\n" + GA_TAG, s, count=1)
    s = re.sub(r'<nav class="(?:site-nav|nav)" aria-label="Main navigation">.*?</nav>', lambda m: nav(path.name), s, count=1, flags=re.S)
    s = re.sub(r"<footer\b.*?</footer>", FOOTER, s, count=1, flags=re.S)
    s = re.sub(r"\n[ \t]*\n[ \t]*\n+", "\n\n", s)
    path.write_text(s)
    print(path.name, len(s))

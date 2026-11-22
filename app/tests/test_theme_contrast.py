"""Every colour set in theme.css (light and dark) must stay readable: text against what it sits on,
measured with the WCAG contrast ratio. A new palette that fails here is not shipped."""
from pathlib import Path
import re
import unittest

THEME = Path(__file__).resolve().parents[1] / "ea_web" / "static" / "theme.css"
TEXT, UI = 4.5, 3.0        # WCAG AA: normal text; large/bold text, borders and other parts of the interface


THEMES = ("light", "warm", "dark", "warmdark")


def rules(css):
    """[(selector, {variable: value})] in source order, for every rule that sets custom properties."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    out = []
    for selector, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        found = dict(re.findall(r"(--[\w-]+)\s*:\s*([^;]+);", body))
        if found:
            out.append((" ".join(selector.split()), {k: v.strip() for k, v in found.items()}))
    return out


def blocks(css):
    out = {}
    for selector, found in rules(css):
        out.setdefault(selector, {}).update(found)
    return out


def _match(selector, theme, palette):
    """Specificity of a :root selector for <html data-theme data-palette>, or None if it does not apply."""
    if not selector.startswith(":root"):
        return None
    attrs = re.findall(r'\[data-(\w+)(?:="(\w+)")?\]', selector)
    have = {"theme": theme, "palette": palette}
    for name, value in attrs:
        if name not in have or (value and have[name] != value):
            return None
    return 1 + len(attrs)


def resolve(css, theme, palette):
    """The variables as the browser works them out: higher specificity wins, then the later rule."""
    chosen = {}
    for order, (selectors, found) in enumerate(rules(css)):
        spec = max((m for sel in selectors.split(",") if (m := _match(sel.strip(), theme, palette)) is not None), default=None)
        if spec is None:
            continue
        for k, v in found.items():
            if k not in chosen or (spec, order) >= chosen[k][0]:
                chosen[k] = ((spec, order), v)
    return {k: v for k, (_, v) in chosen.items()}


def palette_names(css):
    return ["orange"] + sorted(set(re.findall(r'data-palette="(\w+)"', css)) - {"orange"})


def palettes(css=None):
    """{(palette, background): variables} for every palette and every background."""
    css = css or THEME.read_text(encoding="utf-8")
    return {(p, t): resolve(css, t, p) for p in palette_names(css) for t in THEMES}


def luminance(hex_colour):
    h = hex_colour.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    def channel(v):
        v = int(v, 16) / 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    r, g, bl = (channel(h[i:i + 2]) for i in (0, 2, 4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl


def ratio(a, b):
    la, lb = sorted((luminance(a), luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# (foreground, background, minimum, what it is)
PAIRS = [
    ("--ink", "--bg", TEXT, "text on the page"), ("--ink", "--card", TEXT, "text on cards"),
    ("--ink", "--panel", TEXT, "text in the detail panel"), ("--ink", "--sheet", TEXT, "text in cover excerpts"),
    ("--muted", "--card", TEXT, "secondary text on cards"), ("--muted", "--bg", TEXT, "secondary text on the page"),
    ("--muted", "--sheet", TEXT, "light text in cover excerpts"),
    ("--on-ink", "--ink", TEXT, "text on dark blocks (type labels, selected buttons)"),
    ("--on-accent", "--accent", TEXT, "text on the accent (buttons, Not organized)"),
    ("--accent-ink", "--card", TEXT, "accent used as text on cards"), ("--accent-ink", "--panel", TEXT, "accent text in the detail panel"),
    ("--rail-ink", "--rail", TEXT, "side rail text"), ("--rail-muted", "--rail", TEXT, "side rail secondary text"),
    ("--rail-ink", "--rail-active", TEXT, "the selected rail item"),
    ("--on-accent", "--accent", TEXT, "rail counters on the accent"),
    ("--active", "--card", UI, "frame of the selected card"),
]
KINDS = ["--k-slides", "--k-sheet", "--k-document", "--k-pdf", "--k-image", "--k-archive", "--k-text",
         "--k-collection", "--k-note", "--k-file"]


def problems(vars_):
    out = []
    for fg, bg, minimum, what in PAIRS:
        f = vars_.get(fg) or (vars_["--accent"] if fg == "--active" else None)
        r = ratio(f, vars_[bg])
        if r < minimum:
            out.append(f"{what}: {fg} on {bg} = {r:.2f} (needs {minimum})")
    for k in KINDS:                       # type code text (bold) and colour bars on cards
        r = ratio(vars_[k], vars_["--card"])
        if r < UI:
            out.append(f"file type colour {k} on cards = {r:.2f} (needs {UI})")
    return out


class ContrastTests(unittest.TestCase):
    def test_every_palette_is_readable_in_light_and_dark(self):
        found = palettes()
        self.assertGreaterEqual(len(found), 20)
        for key, vars_ in found.items():
            with self.subTest(palette=key):
                self.assertEqual(problems(vars_), [])

    def test_a_dark_version_sets_everything_its_light_version_sets(self):
        css = THEME.read_text(encoding="utf-8")
        for name in palette_names(css)[1:]:
            mine = [(sel, found) for sel, found in rules(css) if f'data-palette="{name}"' in sel]
            light = {k for sel, found in mine if "data-theme" not in sel for k in found}
            dark = {k for sel, found in mine if 'data-theme="dark"' in sel for k in found}
            self.assertEqual(sorted(light - dark), [], name)

    def test_warm_backgrounds_keep_the_palette_accent(self):
        css = THEME.read_text(encoding="utf-8")
        for name in palette_names(css):
            self.assertEqual(resolve(css, "warm", name)["--accent"], resolve(css, "light", name)["--accent"], name)
            self.assertEqual(resolve(css, "warmdark", name)["--accent"], resolve(css, "dark", name)["--accent"], name)
            self.assertNotEqual(resolve(css, "warm", name)["--bg"], resolve(css, "light", name)["--bg"], name)

    def test_the_settings_offer_exactly_these_palettes(self):
        from ea_web.server import PALETTES, THEMES as SERVER_THEMES
        names = {p for p, _ in palettes()}
        self.assertEqual(set(PALETTES), names)
        self.assertEqual(tuple(SERVER_THEMES), THEMES)
        js = (THEME.parent / "js" / "09-settings.js").read_text(encoding="utf-8")
        for name in names | set(THEMES):
            self.assertIn(f"['{name}'", js)


if __name__ == "__main__":
    unittest.main()

"""Keyword matching shared by card fields and indexed attachment text."""
from decimal import Decimal
from functools import lru_cache
import re
import unicodedata


def _fold_width(value):
    return unicodedata.normalize("NFKC", str(value)).replace("μ", "u")


@lru_cache(maxsize=262_144)
def _norm_text(value):
    return _fold_width(value).casefold().replace("μ", "u").strip()


def norm(value):
    # Cached (1.9.8): a search compares every card's title, notes, tags and file names with each term, and
    # the same texts come back for the next keystroke.
    return _norm_text(value) if isinstance(value, str) else _norm_text(str(value))


_DECIMAL = r"[+-]?[0-9]+(?:\.[0-9]+)?"
_MAGNITUDE = r"[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]{1,4})?"
_NUMBER = re.compile(_DECIMAL)
_NUMBER_IN_TEXT = re.compile(rf"(?<![a-z0-9_.]){_DECIMAL}(?![a-z0-9_.])")
_QUANTITY = re.compile(rf"(?<![A-Za-z0-9_.+-])({_MAGNITUDE})[^\S\r\n]*"
                       r"([A-Za-zΩω%°]+)(?![A-Za-z0-9_Ωω])")
_BASE_UNITS = frozenset(("a", "v", "w", "h", "f", "hz", "s", "m", "ω", "pa", "j"))
_OTHER_UNITS = frozenset(("%", "°c", "°f", "db", "dbm", "rpm"))
_PREFIXES = frozenset(("p", "n", "u", "m", "c", "d", "k", "M", "G", "T", "f"))


def _unit(symbol):
    """Keep the SI prefix's case (mA and MA are different quantities)."""
    folded = symbol.casefold().replace("ohm", "ω")
    if folded in _BASE_UNITS or folded in _OTHER_UNITS:
        return folded
    if symbol[:1] in _PREFIXES and folded[1:] in _BASE_UNITS:
        return symbol[0] + folded[1:]
    return None


@lru_cache(maxsize=256)
def _quantity(term):
    match = _QUANTITY.fullmatch(_fold_width(term).strip())
    if match and (unit := _unit(match[2])) is not None:
        return Decimal(match[1]), unit
    return None


def query_terms(query):
    """Keep a recognized number and its unit together, including when spaced."""
    # A comma separates words, but not inside a number: 1,000 and 3,3V stay one term.
    parts = [p for p in re.split(r"[\s、]+|(?<![0-9]),|,(?![0-9])", _fold_width(query).strip()) if p]
    terms, pos = [], 0
    while pos < len(parts):
        token = parts[pos]
        if pos + 1 < len(parts) and re.fullmatch(_MAGNITUDE, token) and _unit(parts[pos + 1]):
            pos += 1
            token += parts[pos]
        if any(c.isalnum() for c in token):
            terms.append(token if _quantity(token) else norm(token))
        pos += 1
    return list(dict.fromkeys(terms))


def wall_literal(term):
    """A necessary substring of a plain word, never of a measured quantity.

    Reject numeric shortcuts here. Exponents, alternative units and decimal
    notation must all keep the normal exact matcher.
    """
    folded = norm(term)
    if _quantity(term) or _NUMBER.fullmatch(folded):
        return ""
    return folded.removesuffix("*")


def maybe_contains(value, literal):
    # One-pass scan. Don't evict the exact matcher's LRU with a large wall.
    return literal in value or literal in _fold_width(value).casefold().replace("μ", "u")


def candidate_needles(term):
    """A match must contain at least one of these strings in folded text."""
    quantity = _quantity(term)
    if quantity:
        unit = norm(quantity[1])
        return (unit, unit.replace("ω", "ohm")) if "ω" in unit else (unit,)
    folded = norm(term)
    if _NUMBER.fullmatch(folded):
        return (folded.lstrip("+-").split(".")[0].lstrip("0") or "0",)
    return (folded.removesuffix("*"),)


def _digits(magnitude):
    """Digits every way of writing the number contains: 30 for 30 / 30.0, 5 for 0.5 / .50."""
    body = magnitude.lstrip("+-").split("e")[0].split("E")[0]
    whole, _, fraction = body.partition(".")
    return whole.lstrip("0") or fraction.rstrip("0").lstrip("0") or "0"


def needle_groups(term):
    """Plain strings a match must contain, for the fast first pass in SQLite: every group must
    appear, any one string of a group will do. A number with a unit needs both the unit and the
    number's digits; the unit letters alone ("ma") are in too many ordinary words."""
    quantity = _quantity(term)
    if quantity:
        magnitude = _QUANTITY.fullmatch(_fold_width(term).strip())[1]
        return [candidate_needles(term), (_digits(magnitude),)]
    return [candidate_needles(term)]


def match_position(value, term):
    """Start of the first match in normalized text, or None."""
    if quantity := _quantity(term):
        normalized = _fold_width(value).strip()
        return next((m.start() for m in _QUANTITY.finditer(normalized)
                     if _unit(m[2]) == quantity[1] and Decimal(m[1]) == quantity[0]), None)
    value, term = norm(value), norm(term)
    if not term:
        return None
    if _NUMBER.fullmatch(term):
        number = Decimal(term)
        return next((m.start() for m in _NUMBER_IN_TEXT.finditer(value) if Decimal(m[0]) == number), None)
    if re.search(r"[\u3400-\u9fff\u3040-\u30ff]", term):
        pos = value.find(term)
        return pos if pos >= 0 else None
    prefix = term.endswith("*")
    needle = term.removesuffix("*")
    if not needle:
        return None
    match = re.search(r"(?<![a-z0-9])" + re.escape(needle) + ("" if prefix else r"(?![a-z0-9])"), value)
    return match.start() if match else None


def matches_term(value, term):
    return match_position(value, term) is not None

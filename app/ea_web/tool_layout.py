"""Bounded per-archive choices for the five existing wall buttons. No executable shortcuts."""
import json

SETTING = "ui:lab-tools"
NAMES = ("open", "space", "quick", "compare", "jump")
# Leave text editing, browser and system shortcuts alone. Alt+B belongs to card handoff.
KEYS = tuple("Alt+" + key for key in "ACGHIJKLMNOPQRSTUVWXYZ0123456789") + tuple(
    "Ctrl+Shift+" + key for key in "0123456789"
)


def defaults():
    return {"pins": ["open", "space"], "keys": {
        "open": "Alt+T", "space": "", "quick": "", "compare": "Alt+C", "jump": ""}}


def valid(value):
    if not isinstance(value, dict) or value.keys() != {"pins", "keys"}:
        return False
    pins, keys = value["pins"], value["keys"]
    if (not isinstance(pins, list) or len(pins) > len(NAMES) or any(k not in NAMES for k in pins)
            or len(set(pins)) != len(pins) or not isinstance(keys, dict) or keys.keys() != set(NAMES)):
        return False
    if any(k != "" and k not in KEYS for k in keys.values()):
        return False
    assigned = [key for key in keys.values() if key]
    return len(assigned) == len(set(assigned))


def read(archive):
    try:
        value = json.loads(archive.setting(SETTING, "{}"))
    except (TypeError, ValueError, RecursionError):
        value = None
    return {"layout": value if valid(value) else defaults(), "defaults": defaults(), "available": KEYS}

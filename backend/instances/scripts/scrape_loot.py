"""
Scrape WoW Forever raid loot into ../<shortname>.json.

Loot tables (bosses, item ids, drop chances) come from the classicwowforever.com
raid-loot pages, which publish per-boss drop rates counted from Wowhead.
Item details (name, quality, icon, tooltip) come from Wowhead's tooltip API.
Wowhead's own NPC pages sit behind an AWS WAF challenge, so they aren't used.

instances.json lists each instance with its "lootUrl". Set "greens": true on an
instance to keep uncommon (green) items.

Responses are cached in ./cache so a rerun doesn't fetch everything again.
Delete the cache dir to force a fresh scrape.

Env vars:
  SCRAPE_DELAY     seconds to wait between uncached requests (default 1.0)
"""

import hashlib
import html
import json
import os
import re
import sys
import time
from functools import lru_cache
from pathlib import Path

import requests
from tqdm import tqdm

TOOLTIP_URL = "https://nether.wowhead.com/forever/tooltip/item/{}"
CACHE_DIR = Path(__file__).parent / "cache"
DELAY = float(os.environ.get("SCRAPE_DELAY", "1.0"))

session = requests.Session()
session.headers.update(
    {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:161.0) Gecko/20100101 Firefox/161.0",
        "Accept-Language": "en-US,en;q=0.9",
    }
)


def fetch(url):
    CACHE_DIR.mkdir(exist_ok=True)
    cache_file = CACHE_DIR / hashlib.sha1(url.encode()).hexdigest()
    if cache_file.exists():
        return cache_file.read_text()
    time.sleep(DELAY)
    res = session.get(url, timeout=30)
    if res.status_code != 200:
        raise RuntimeError(f"GET {url} -> HTTP {res.status_code}")
    cache_file.write_text(res.text)
    return res.text


# --- loot tables ------------------------------------------------------------

BOSS_RE = re.compile(r'<div id="rl-boss-[^"]*" class="rl-boss">')
BOSS_NAME_RE = re.compile(r'aria-label="([^"]+) drop rates"')
ROW_RE = re.compile(
    r'data-game-item="(\d+)".*?class="k-num rl-rate">[\d.]+%<small class="rl-rate-sub">'
    r"([\d,]+)<!-- -->/<!-- -->([\d,]+)</small>",
    re.S,
)


def num(s):
    return int(s.replace(",", ""))


def extract_loot_table(url):
    """Return [(boss_name, [(item_id, percent), ...]), ...] in page order."""
    text = fetch(url)
    starts = [m.start() for m in BOSS_RE.finditer(text)]
    if not starts:
        raise RuntimeError(f"No boss tables found on {url}, has the page layout changed?")
    bosses = []
    for i, start in enumerate(starts):
        end = starts[i + 1] if i + 1 < len(starts) else text.find("</section>", start)
        block = text[start:end]
        name = html.unescape(BOSS_NAME_RE.search(block).group(1))
        drops = [(int(item_id), num(dropped) / num(kills) * 100) for item_id, dropped, kills in ROW_RE.findall(block)]
        bosses.append((name, drops))
    return bosses


def fmt(p):
    return round(abs(p), 0)


# --- item tooltips ----------------------------------------------------------


@lru_cache(maxsize=None)
def get_tooltip_data(item_id):
    return json.loads(fetch(TOOLTIP_URL.format(item_id)))


UNWANTED_TOOLTIP_RE = re.compile(
    r'<div class="whtt-(?:extra )?(?:whtt-)?(?:sellprice|droppedby|dropchance)">.*?</div>', re.S
)


def strip_tooltip(tooltip):
    """Remove sell price, "Dropped by" and "Drop Chance" lines from a tooltip."""
    return UNWANTED_TOOLTIP_RE.sub("", tooltip)


def clean(tooltip):
    """Strip Wowhead's markup comments and inline tags so matching is simple."""
    t = re.sub(r"<!--.*?-->", "", tooltip)
    t = re.sub(r"</?(span|a)\b[^>]*>", "", t)
    return t


SLOTS = [
    "Class",
    "Token",
    "Head",
    "Neck",
    "Shoulder",
    "Back",
    "Chest",
    "Wrist",
    "Hands",
    "Waist",
    "Legs",
    "Feet",
    "Finger",
    "Trinket",
    "Main Hand",
    "Off Hand",
    "Held In Off-Hand",
    "One-Hand",
    "Two-Hand",
    "Ranged",
    "Relic",
    "Quest Item",
    "Mount",
    "Bag",
    "Profession",
    "Materials",
    "Consumable",
    "Companion",
    "Books",
    "Miscellaneous",
]


def get_slot(tooltip):
    t = clean(tooltip).lower()
    for slot in SLOTS:
        slots = []
        if "<br />quest item<br />" in t or "this item begins a quest" in t:
            slots.append("Quest Item")
        if f"<td>{slot}</td>".lower() in t:
            slots.append(slot)
        if "<th>thrown</th>" in t:
            slots.append("Ranged")
        if slots:
            return slots
    if get_classes(tooltip):
        # Class-restricted with no equip slot, e.g. tier tokens
        return ["Token"]
    return ["Miscellaneous"]


TYPES = ["Plate", "Axe", "Libram", "Staff", "Fist", "Weapon", "Dagger", "Mail", "Polearm", "Shield", "Gun", "Crossbow", "Bow", "Thrown", "Wand", "Cloth", "Mace", "Sword", "Totem", "Leather", "Idol"]


def get_type(tooltip):
    t = clean(tooltip).lower()
    for ty in TYPES:
        if re.search(rf"<th>{ty.lower()},?</th>", t):
            return [ty]
    return []


def get_classes(tooltip):
    text = re.sub(r"<br\s*/?>|</div>|</td>", "\n", clean(tooltip))
    text = re.sub(r"<[^>]+>", "", text)
    match = re.search(r"Classes:\s*([^\n]+)", text)
    if match:
        return [c.strip() for c in match.group(1).split(",") if c.strip()]
    return []


# --- instance ---------------------------------------------------------------


def extract_loot_instance(instance):
    items = {}
    bosses = []
    npcs = []
    for boss_name, drops in extract_loot_table(instance["lootUrl"]):
        boss_id = len(bosses)
        print(f"  {boss_name}")
        for item_id, percent in tqdm(drops):
            try:
                tooltip_data = dict(get_tooltip_data(item_id))
                tooltip_data["tooltip"] = strip_tooltip(tooltip_data["tooltip"])
            except Exception as e:
                print(f"  ! could not fetch tooltip for {item_id}: {e}", file=sys.stderr)
                continue
            if not instance.get("greens", False) and tooltip_data["quality"] <= 2:
                continue
            drop = {"chance": fmt(percent), "bossId": boss_id, "npcId": boss_id}
            if item_id in items:
                # Same item from several bosses (e.g. tier tokens)
                items[item_id]["dropsFrom"].append(drop)
                continue
            items[item_id] = {
                "id": item_id,
                "name": tooltip_data["name"],
                "classes": get_classes(tooltip_data["tooltip"]),
                "quality": tooltip_data["quality"],
                "tooltip": tooltip_data["tooltip"],
                "icon": tooltip_data["icon"].lower() + ".png",
                "dropsFrom": [drop],
                "slots": get_slot(tooltip_data["tooltip"]),
                "types": get_type(tooltip_data["tooltip"]),
            }
        bosses.append({"id": boss_id, "name": boss_name})
        npcs.append({"id": boss_id, "name": boss_name, "bossId": boss_id})
    return list(items.values()), bosses, npcs


def main():
    os.chdir(Path(__file__).parent)
    with open("instances.json") as f:
        instances = json.load(f)

    for instance in instances:
        print(instance["name"])
        items, bosses, npcs = extract_loot_instance(instance)
        with open(f"../{instance['shortname']}.json", "w") as f:
            f.write(
                json.dumps(
                    {
                        "id": instance["id"],
                        "shortname": instance["shortname"],
                        "name": instance["name"],
                        "items": items,
                        "bosses": bosses,
                        "npcs": npcs,
                    },
                    indent=2,
                    ensure_ascii=False,
                )
                + "\n"
            )
        print(f"  -> ../{instance['shortname']}.json: {len(items)} items, {len(bosses)} bosses")


if __name__ == "__main__":
    main()

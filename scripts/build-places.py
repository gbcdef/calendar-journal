# /// script
# requires-python = ">=3.11"
# dependencies = ["osmium==4.4.0"]
# ///
"""Build an optional local, read-only OpenStreetMap lookup DB from Geofabrik PBFs."""
import argparse
import json
import sqlite3
import tempfile
from pathlib import Path

import osmium

ROADS = set("primary secondary tertiary residential living_street pedestrian service "
            "unclassified trunk motorway footway cycleway road".split())
SITES = set("school university college kindergarten hospital theatre arts_centre "
            "marketplace library townhall bus_station cinema".split())


def kind(obj):
    tags = obj.tags
    if "highway" in tags:
        if obj.is_way() and tags["highway"] in ROADS:
            return "road"
        return None
    if tags.get("shop") in ("mall", "department_store", "supermarket") or \
            tags.get("building") in ("mall", "retail"):
        return "mall"
    if tags.get("landuse") == "residential" or tags.get("place") in ("neighbourhood", "quarter"):
        return "residential"
    if tags.get("amenity") in SITES or tags.get("leisure") in ("park", "stadium", "sports_centre") or \
            tags.get("tourism") in ("museum", "zoo", "theme_park", "hotel", "attraction") or \
            tags.get("railway") == "station" or tags.get("landuse") in ("retail", "commercial", "industrial"):
        return "site"
    if tags.get("place") in ("village", "hamlet"):
        return "village"
    if "shop" in tags or "building" in tags or "office" in tags or "tourism" in tags or \
            ("amenity" in tags and tags["amenity"] not in ("parking", "toilets", "waste_basket")):
        return "poi"
    return None


def load(db, source):
    with tempfile.TemporaryDirectory() as temp:
        # Disk-backed sparse lookup keeps large node IDs out of RAM.
        proc = osmium.FileProcessor(source, osmium.osm.NODE | osmium.osm.WAY)
        proc.with_locations("sparse_file_array," + temp + "/nodes")
        proc.with_filter(osmium.filter.KeyFilter("name", "name:zh", "name:zh-Hans"))
        for obj in proc:
            category = kind(obj)
            if not category:
                continue
            name = (obj.tags.get("name:zh-Hans") or obj.tags.get("name:zh") or obj.tags["name"]).strip()
            if not name or len(name) > 100 or name.isdigit():
                continue
            if obj.is_node():
                points = [(obj.location.x, obj.location.y)]
            else:
                if not obj.nodes or (category != "road" and not obj.is_closed()):
                    continue
                points = [(n.location.x, n.location.y) for n in obj.nodes if n.location.valid()]
                if len(points) != len(obj.nodes) or len(points) < (2 if category == "road" else 4):
                    continue
            # Signed IDs distinguish ways and nodes, and deduplicate overlapping extracts.
            key = obj.id if obj.is_node() else -obj.id
            row = db.execute("INSERT OR IGNORE INTO features VALUES(?,?,?,?)",
                             (key, category, name, json.dumps(points, separators=(",", ":"))))
            if row.rowcount:
                x, y = zip(*points)
                db.execute("INSERT INTO boxes VALUES(?,?,?,?,?)", (key, min(x), max(x), min(y), max(y)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("sources", type=Path, nargs="+")
    args = parser.parse_args()
    # Never update the live copy in place. Build, check and then publish a new file.
    with args.output.open("xb"):
        pass
    db = sqlite3.connect(args.output)
    db.executescript("""
    PRAGMA journal_mode=OFF;
    PRAGMA synchronous=OFF;
    PRAGMA cache_size=-98304;
    CREATE TABLE features(id INTEGER PRIMARY KEY, kind TEXT, name TEXT, geometry TEXT);
    CREATE VIRTUAL TABLE boxes USING rtree_i32(id,west,east,south,north);
    CREATE TABLE sources(name TEXT, attribution TEXT);
    """)
    for source in args.sources:
        print("Loading", source.name, flush=True)
        load(db, source)
        db.execute("INSERT INTO sources VALUES(?,?)", (source.name, "© OpenStreetMap contributors, ODbL 1.0"))
        db.commit()
    print(db.execute("SELECT kind,count(*) FROM features GROUP BY kind").fetchall())
    if db.execute("PRAGMA quick_check").fetchone() != ("ok",) or not db.execute("SELECT 1 FROM features LIMIT 1").fetchone():
        raise ValueError("Map index verification failed")
    db.close()


if __name__ == "__main__":
    main()

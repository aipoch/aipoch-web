"""Submit changes in the production sitemap using only the runner's standard library."""

import json
import re
import sys
from contextlib import closing
from datetime import datetime, timezone
from http.client import HTTPSConnection
from pathlib import Path
from xml.etree import ElementTree

HOST = "aipoch.com"
KEY_PATH = "/indexnow.txt"
SNAPSHOT = Path(".next/indexnow.json")


def request(host, path, payload=None):
    with closing(HTTPSConnection(host, timeout=20)) as connection:
        if payload is None:
            connection.request("GET", path)
        else:
            headers = {"Content-Type": "application/json; charset=utf-8"}
            connection.request("POST", path, json.dumps(payload), headers)
        response = connection.getresponse()
        if response.status == 200 or (payload is not None and response.status == 202):
            return response.read() if payload is None else response.status
        raise RuntimeError(f"{host}{path} returned HTTP {response.status}")


def sitemap():
    xml = request(HOST, "/sitemap.xml")
    if b"<!DOCTYPE" in xml:
        raise ValueError("Unexpected sitemap DOCTYPE")
    root = ElementTree.fromstring(xml)
    if root.tag.split("}")[-1] != "urlset":
        raise ValueError("Expected a sitemap URL set")
    pages = {}
    for entry in root.findall("{*}url"):
        url = entry.findtext("{*}loc", "").strip()
        if not re.fullmatch(r"https://aipoch\.com(?:/[^?#\s]*)?", url):
            continue
        modified = entry.findtext("{*}lastmod", "").strip()
        stamp = 0
        if modified:
            date = datetime.fromisoformat(modified)
            stamp = date.replace(tzinfo=date.tzinfo or timezone.utc).timestamp()
        pages[url] = max(pages.get(url, 0), stamp)
    if not pages:
        raise ValueError("No public URLs in sitemap")
    return pages


def save(pages):
    SNAPSHOT.parent.mkdir(exist_ok=True)
    temp = SNAPSHOT.with_suffix(".tmp")
    temp.write_text(json.dumps(pages))
    temp.replace(SNAPSHOT)


def sync():
    pages = sitemap()
    if not SNAPSHOT.exists():
        save(pages)
        print(f"Recorded {len(pages)} URLs. No historical submission.")
        return

    previous = json.loads(SNAPSHOT.read_text())
    if not isinstance(previous, dict) or not previous:
        raise ValueError("Invalid IndexNow snapshot")
    changed = [url for url, stamp in pages.items() if stamp > previous.get(url, -1)]
    if not changed:
        print("No new or updated URLs.")
        return

    key = request(HOST, KEY_PATH).decode("utf-8-sig").strip()
    if not re.fullmatch(r"[a-zA-Z0-9-]{8,128}", key):
        raise ValueError("Invalid IndexNow verification file")
    for start in range(0, len(changed), 10_000):
        batch = changed[start : start + 10_000]
        payload = {
            "host": HOST,
            "key": key,
            "keyLocation": f"https://{HOST}{KEY_PATH}",
            "urlList": batch,
        }
        status = request("api.indexnow.org", "/indexnow", payload)
        # A partial sitemap can omit valid URLs during a temporary upstream outage.
        previous.update((url, pages[url]) for url in batch)
        save(previous)
        print(f"Submitted {len(batch)} URLs (HTTP {status}).")


if __name__ == "__main__":
    try:
        sync()
    except Exception as error:
        sys.exit(f"::error title=IndexNow::{error}")

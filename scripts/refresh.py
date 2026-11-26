"""Refresh the portfolio snapshot and GitHub Markdown charts from public data."""

import json
import os
import re
import tempfile
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

LOGIN = "Shubham142856"
API = "https://api.github.com"
CALENDAR = f"https://github.com/users/{LOGIN}/contributions"
ROOT = Path(__file__).resolve().parents[1]
LEVELS = ("#192c40", "#215157", "#27827f", "#41b6ae", "#64e2df")


def fetch(url, *, api=True):
    headers = {"User-Agent": f"{LOGIN}-profile-dashboard"}
    if api:
        headers.update({"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"})
        if token := os.environ.get("GITHUB_TOKEN"):
            headers["Authorization"] = f"Bearer {token}"
    with urlopen(Request(url, headers=headers), timeout=30) as response:
        raw = response.read().decode("utf-8")
    return json.loads(raw) if api else raw


def count(value):
    if type(value) is not int or value < 0:
        raise ValueError(f"Invalid GitHub count: {value!r}")
    return value


def public_data():
    raw = fetch(f"{API}/users/{LOGIN}")
    user = {key: raw[key] for key in ("login", "name", "followers", "public_repos")}
    if user["login"] != LOGIN:
        raise ValueError("Unexpected GitHub profile")
    count(user["followers"])
    count(user["public_repos"])
    fields = ("name", "description", "language", "topics", "html_url", "fork", "archived",
              "stargazers_count", "forks_count", "created_at", "pushed_at")
    repos = []
    page = 1
    while True:
        rows = fetch(f"{API}/users/{LOGIN}/repos?type=owner&sort=full_name&per_page=100&page={page}")
        if not isinstance(rows, list):
            raise ValueError("Expected a list of public repositories")
        for row in rows:
            if row["private"] is not False or row["owner"]["login"] != LOGIN:
                raise ValueError("Unexpected repository ownership or visibility")
            if row["html_url"] != f"https://github.com/{LOGIN}/{row['name']}":
                raise ValueError("Unexpected repository URL")
            count(row["stargazers_count"])
            count(row["forks_count"])
            repos.append({key: row[key] for key in fields})
        if len(rows) < 100:
            break
        page += 1
    if len({repo["name"] for repo in repos}) != len(repos) or len(repos) != user["public_repos"]:
        raise ValueError("Repository listing incomplete or changed during refresh")
    return user, repos


class CalendarParser(HTMLParser):
    """Pair each dated cell with its accessible, exact daily contribution count."""

    def __init__(self):
        super().__init__()
        self.cells = {}
        self.labels = {}
        self.total_text = ""
        self.label_id = None
        self.heading = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "td" and "data-date" in attrs:
            key = attrs["id"]
            if key in self.cells:
                raise ValueError("Duplicate contribution cell")
            self.cells[key] = (date.fromisoformat(attrs["data-date"]), int(attrs["data-level"]))
        if tag == "tool-tip" and attrs.get("for"):
            self.label_id = attrs["for"]
            self.labels[self.label_id] = ""
        if tag == "h2" and attrs.get("id") == "js-contribution-activity-description":
            self.heading = True

    def handle_endtag(self, tag):
        if tag == "tool-tip":
            self.label_id = None
        if tag == "h2":
            self.heading = False

    def handle_data(self, data):
        if self.label_id:
            self.labels[self.label_id] += data
        if self.heading:
            self.total_text += data

    def days(self):
        days = []
        previous = None
        for key, (day, level) in sorted(self.cells.items(), key=lambda pair: pair[1][0]):
            label = self.labels.get(key, "").strip()
            match = re.match(r"^(No|[\d,]+) contributions? on\b", label)
            if not match or not 0 <= level < len(LEVELS):
                raise ValueError(f"Invalid contribution entry for {day}")
            total = 0 if match[1] == "No" else int(match[1].replace(",", ""))
            if (level == 0) != (total == 0) or (previous and day != previous + timedelta(days=1)):
                raise ValueError(f"Inconsistent calendar data for {day}")
            previous = day
            days.append({"date": day.isoformat(), "count": total, "level": level})
        heading = re.search(r"([\d,]+)\s+contributions?\b", self.total_text)
        if not 364 <= len(days) <= 372 or not heading:
            raise ValueError("Incomplete annual contribution calendar")
        if sum(day["count"] for day in days) != int(heading[1].replace(",", "")):
            raise ValueError("Daily contributions differ from GitHub's annual total")
        return days


def element(parent, tag, **attrs):
    return ET.SubElement(parent, tag, {key.replace("_", "-"): str(value) for key, value in attrs.items()})


def canvas(height, title, description):
    root = ET.Element("svg", {"xmlns": "http://www.w3.org/2000/svg", "viewBox": f"0 0 880 {height}",
                              "role": "img", "aria-labelledby": "title desc",
                              "font-family": "system-ui, sans-serif"})
    element(root, "title", id="title").text = title
    element(root, "desc", id="desc").text = description
    element(root, "rect", x=1, y=1, width=878, height=height - 2, rx=16,
            fill="#091422", stroke="#264050")
    return root


def label(root, x, y, value, size, fill="#b0c4d2", **attrs):
    element(root, "text", x=x, y=y, fill=fill, font_size=size, **attrs).text = str(value)


def statistics(user, repos, stamp):
    metrics = (("Public repositories", len(repos)), ("Original repositories", sum(not r["fork"] for r in repos)),
               ("Stars across repos", sum(r["stargazers_count"] for r in repos)), ("Followers", user["followers"]))
    root = canvas(138, "GitHub statistics", ", ".join(f"{v} {k.lower()}" for k, v in metrics))
    label(root, 28, 32, "GITHUB  /  PUBLIC RECORD", 13, "#64e2df", letter_spacing=2)
    label(root, 852, 32, stamp, 14, text_anchor="end")
    for i, (key, value) in enumerate(metrics):
        x = 28 + i * 214
        if i:
            element(root, "path", d=f"M{x-16} 55v60", stroke="#233b4b")
        label(root, x, 87, f"{value:,}", 36, "#eef6fa", font_weight=600)
        label(root, x, 114, key, 16)
    return ET.tostring(root, encoding="unicode") + "\n"


def contribution_chart(days):
    first = date.fromisoformat(days[0]["date"])
    start = first - timedelta(days=(first.weekday() + 1) % 7)
    last = days[-1]["date"]
    total = sum(day["count"] for day in days)
    root = canvas(232, "GitHub contribution calendar", f"{total:,} contributions from {first} to {last}.")
    label(root, 28, 35, f"{total:,} contributions", 24, "#ecf5f8", font_weight=600)
    label(root, 852, 33, f"{first}  —  {last}", 14, text_anchor="end")
    for dow, name in ((1, "Mon"), (3, "Wed"), (5, "Fri")):
        label(root, 24, 87 + dow * 15, name, 12)
    for day in days:
        when = date.fromisoformat(day["date"])
        week, dow = divmod((when - start).days, 7)
        x = 60 + week * 15
        if when.day == 1:
            label(root, x, 65, when.strftime("%b"), 12)
        cell = element(root, "rect", x=x, y=76 + dow * 15, width=12, height=12, rx=2,
                       fill=LEVELS[day["level"]])
        element(cell, "title").text = f"{when}: {day['count']} contributions"
    label(root, 28, 211, "Public GitHub profile calendar", 14)
    label(root, 685, 211, "Less", 13)
    for i, color in enumerate(LEVELS):
        element(root, "rect", x=722 + i * 17, y=200, width=13, height=13, rx=2, fill=color)
    label(root, 814, 211, "More", 13)
    return ET.tostring(root, encoding="unicode") + "\n"


def publish_files(files):
    staged = []
    try:
        for dest, content in files.items():
            dest.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n",
                                             dir=dest.parent, delete=False) as stream:
                staged.append((Path(stream.name), dest))
                stream.write(content)
        for tmp, dest in staged:
            tmp.replace(dest)
    finally:
        for tmp, _ in staged:
            tmp.unlink(missing_ok=True)


def main():
    user, repos = public_data()
    calendar = CalendarParser()
    calendar.feed(fetch(CALENDAR, api=False))
    calendar.close()
    days = calendar.days()
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    snapshot = {"updated_at": stamp, "user": user, "repos": repos, "contributions": {"days": days}}
    publish_files({
        ROOT / "docs/data/github.json": json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n",
        ROOT / "docs/assets/stats.svg": statistics(user, repos, stamp[:10]),
        ROOT / "docs/assets/contributions.svg": contribution_chart(days),
    })
    print(f"Verified {len(repos)} repositories and {len(days)} daily contribution counts.")


if __name__ == "__main__":
    main()

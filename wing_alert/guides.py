"""Spot guides from docs/spots/*.md, with YouTube links as preview cards (FR-2.7, FR-8, FR-26.2)."""

import re
from dataclasses import dataclass, field
from html import escape
from pathlib import Path

import markdown

_LIST_LINK = re.compile(r"^\s*[-*] \[(?P<title>[^\]]+)\]\((?P<url>[^)\s]+)\)\s*$")
_VIDEO_ID = re.compile(r"(?:youtu\.be/|youtube\.com/(?:watch\?v=|shorts/))(?P<id>[\w-]{11})")
_TITLE = re.compile(r"^# (.+)$", re.M)
_MAP_LINK = re.compile(r"^\[Google Maps\]\((https://[^)\s]+)\)\s*$", re.M)
_WORKS_FROM = re.compile(r"^\*\*Works from:\*\* (.+)$", re.M)
_SECTION = re.compile(r"^## (.+)$", re.M)
_VIDEOS = '<div class="videos" tabindex="0" role="group" aria-label="Videos">'


@dataclass(frozen=True)
class Section:
    title: str
    html: str

    @property
    def has_videos(self) -> bool:
        return _VIDEOS in self.html

    @property
    def has_table(self) -> bool:
        return "<table>" in self.html


@dataclass(frozen=True)
class Guide:
    """One Markdown file, taken apart for its place on the page (FR-26.2)."""

    id: str
    name: str
    map_url: str | None = None
    works_from: str | None = None  # the guide's own words, as HTML
    lead: str = ""
    sections: list[Section] = field(default_factory=list)

    @property
    def is_empty(self) -> bool:
        return not (self.lead or self.sections)


def read_guide(path: Path) -> Guide | None:
    if not path.exists():
        return None
    text, name = _take(_TITLE, path.read_text())
    lead, *parts = _SECTION.split(text)
    lead, map_url = _take(_MAP_LINK, lead)
    lead, works_from = _take(_WORKS_FROM, lead)
    return Guide(
        id=path.stem,
        name=name or path.stem.replace("_", " ").title(),
        map_url=map_url,
        works_from=works_from and _inline(works_from),
        lead=_html(lead),
        sections=[
            Section(title.strip(), _html(body))
            for title, body in zip(parts[::2], parts[1::2], strict=True)
        ],
    )


def unforecast_guides(folder: Path, spot_ids: set[str]) -> list[Guide]:
    """Guides with no spot in the config: shown without a forecast (FR-8.3)."""
    guides = (read_guide(path) for path in sorted(folder.glob("*.md")))
    return [guide for guide in guides if guide and guide.id not in spot_ids]


def _take(pattern: re.Pattern[str], text: str) -> tuple[str, str | None]:
    """The text without the pattern's first match, and what the match held."""
    match = pattern.search(text)
    if not match:
        return text, None
    return text[: match.start()] + text[match.end() :], match[1].strip()


def _html(text: str) -> str:
    return markdown.markdown(video_cards(text), extensions=["tables"])


def _inline(text: str) -> str:
    return markdown.markdown(text).removeprefix("<p>").removesuffix("</p>")


def video_id(url: str) -> str | None:
    match = _VIDEO_ID.search(url)
    return match["id"] if match else None


def video_cards(text: str) -> str:
    """Each run of list items that are only a YouTube link becomes one grid of cards."""
    out: list[str] = []
    cards: list[str] = []
    for line in text.splitlines():
        if card := _card(line):
            cards.append(card)
            continue
        out += _grid(cards)
        cards = []
        out.append(line)
    return "\n".join(out + _grid(cards)) + "\n"


def _card(line: str) -> str | None:
    match = _LIST_LINK.match(line)
    vid = video_id(match["url"]) if match else None
    if not match or not vid:
        return None
    return (
        f'<a class="video" href="{escape(match["url"])}">'
        f'<img src="https://i.ytimg.com/vi/{vid}/hqdefault.jpg" alt="" loading="lazy">'
        f"<span>{escape(match['title'])}</span></a>"
    )


def _grid(cards: list[str]) -> list[str]:
    return ["", _VIDEOS, *cards, "</div>", ""] if cards else []

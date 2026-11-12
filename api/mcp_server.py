"""
FastMCP Server for 6G Evolution Intelligence (v2 Platform)
Exposes 6G tracker data, Technology Readiness Matrix, IMT-2030 Horizon Roadmap,
WRC-27 Spectrum Watchlist, and Stakeholder Briefing generation as MCP tools.
"""
import json
from collections import Counter
from pathlib import Path
from typing import List, Optional

from config.feeds import classify_source_category
from pipeline.exporters import (
    build_horizon_roadmap,
    build_technology_readiness,
    build_wrc27_watchlist,
    normalize_horizon,
)

# Multi-version MCP SDK compatibility (supports mcp 1.x FastMCP, mcp 2.x MCPServer, and standalone fastmcp)
try:
    from mcp.server.fastmcp import FastMCP

    mcp = FastMCP("6g-intelligence-mcp", json_response=True)
except (ModuleNotFoundError, TypeError):
    try:
        from mcp.server.mcpserver import MCPServer

        mcp = MCPServer("6g-intelligence-mcp")
    except (ModuleNotFoundError, TypeError):
        try:
            from fastmcp import FastMCP

            mcp = FastMCP("6g-intelligence-mcp")
        except ModuleNotFoundError:
            raise ImportError(
                "Neither mcp (v1/v2) nor fastmcp is available. "
                "Install with: pip install 'mcp>=1.22.0,<2.0.0'"
            )

# Resolve the digest file relative to this module so the server works
# regardless of the working directory it is started from.
DIGEST_FILE = str(Path(__file__).parent.parent / "latest_digest.json")

_VALID_REGIONS = {"US", "China", "EU", "Japan", "Korea", "India"}
_VALID_HORIZONS = {"near-term", "mid-term", "long-term"}
_MAX_TOPIC_LENGTH = 100


# === Helper Functions ===


def load_digest() -> dict:
    """Load the latest digest file with error handling."""
    try:
        with open(DIGEST_FILE, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {"date": "", "articles": [], "standardization": {}}


def _get_corpus(data: dict, include_archive: bool = True) -> List[dict]:
    """Return rolling 90-day archive if available and requested, else latest cycle articles."""
    if include_archive and data.get("archive_articles"):
        return data["archive_articles"]
    return data.get("articles", [])


# === Core & v2 Intelligence Tools ===


@mcp.tool()
def get_latest_6g_news(
    min_importance: int = 5,
    region: Optional[str] = None,
    category: Optional[str] = None,
    include_archive: bool = True,
) -> List[dict]:
    """
    Get the latest 6G technology news and analysis.

    Args:
        min_importance: Minimum importance score (0-10). Default 5.
        region: Filter by region (US, China, EU, Japan, Korea, India). Optional.
        category: Filter by category ('Vendor & Carrier Trials', 'Academic Research',
                  'Policy & Alliances', 'Industry Media'). Optional.
        include_archive: Search across the 90-day rolling archive when True (default).
    """
    min_importance = max(0, min(10, int(min_importance)))

    if region is not None and region not in _VALID_REGIONS:
        raise ValueError(
            f"Invalid region '{region}'. Must be one of: {sorted(_VALID_REGIONS)}"
        )

    data = load_digest()
    corpus = _get_corpus(data, include_archive=include_archive)

    articles = [
        a
        for a in corpus
        if (a.get("ai_insights") or {}).get("overall_6g_importance", 0)
        >= min_importance
    ]

    if region:
        articles = [
            a
            for a in articles
            if (a.get("ai_insights") or {}).get("source_region") == region
        ]

    if category:
        cat_low = category.strip().lower()
        articles = [
            a
            for a in articles
            if (
                a.get("category")
                or classify_source_category(a.get("source", ""))
            ).lower()
            == cat_low
        ]

    return articles


@mcp.tool()
def get_3gpp_release21_status() -> dict:
    """
    Get current status of 3GPP Release 21 (6G/IMT-2030) standardization.
    """
    data = load_digest()
    progress = data.get("standardization", {}).get("release_21_progress", {})

    return {
        "progress_percentage": progress.get("progress_percentage", 0),
        "completed": progress.get("completed", 0),
        "total_work_items": progress.get("total_work_items", 0),
        "in_progress": progress.get("in_progress", 0),
        "postponed": progress.get("postponed", 0),
        "last_updated": progress.get("last_updated", ""),
        "data_source": progress.get("data_source", "unknown"),
        "working_groups": progress.get("work_items_by_group", {}),
    }


@mcp.tool()
def get_recent_3gpp_meetings(working_group: Optional[str] = None) -> List[dict]:
    """
    Get recent 3GPP standardization meeting reports with key agreements.
    """
    data = load_digest()
    meetings = data.get("standardization", {}).get("recent_meetings", [])

    if working_group:
        meetings = [
            m
            for m in meetings
            if m.get("working_group") == working_group.upper()
        ]

    return meetings


@mcp.tool()
def search_6g_topics(
    topic: str, min_importance: int = 0, include_archive: bool = True
) -> List[dict]:
    """
    Search for articles covering specific 6G topics or technologies across the archive.
    """
    topic = str(topic).strip()[:_MAX_TOPIC_LENGTH]
    min_importance = max(0, min(10, int(min_importance)))
    topic_lower = topic.lower()

    data = load_digest()
    corpus = _get_corpus(data, include_archive=include_archive)

    matching = []
    for article in corpus:
        insights = article.get("ai_insights") or {}

        topics_str = json.dumps(insights.get("6g_topics", [])).lower()
        concepts_str = json.dumps(insights.get("emerging_concepts", [])).lower()
        title_str = article.get("title", "").lower()
        summary_str = article.get("summary", "").lower()

        if (
            topic_lower in topics_str
            or topic_lower in concepts_str
            or topic_lower in title_str
            or topic_lower in summary_str
        ):
            if insights.get("overall_6g_importance", 0) >= min_importance:
                matching.append(article)

    matching.sort(
        key=lambda a: (a.get("ai_insights") or {}).get(
            "overall_6g_importance", 0
        ),
        reverse=True,
    )
    return matching


@mcp.tool()
def analyze_regional_momentum(include_archive: bool = True) -> dict:
    """
    Analyze regional 6G momentum and leadership based on tracked articles.
    """
    data = load_digest()
    corpus = _get_corpus(data, include_archive=include_archive)

    regional_scores = {
        "US": 0,
        "China": 0,
        "EU": 0,
        "Japan": 0,
        "Korea": 0,
        "India": 0,
    }
    article_count = {
        "US": 0,
        "China": 0,
        "EU": 0,
        "Japan": 0,
        "Korea": 0,
        "India": 0,
    }

    for article in corpus:
        world_power = (article.get("ai_insights") or {}).get(
            "world_power_impact", {}
        )
        for region, score in world_power.items():
            if region in regional_scores:
                regional_scores[region] += score
                if score > 0:
                    article_count[region] += 1

    regional_avg = {
        region: (
            round(score / article_count[region], 2)
            if article_count[region] > 0
            else 0
        )
        for region, score in regional_scores.items()
    }

    leader = (
        max(regional_scores, key=regional_scores.get)
        if any(regional_scores.values())
        else "None"
    )

    return {
        "date": data.get("date", ""),
        "total_scores": regional_scores,
        "average_impact_per_article": regional_avg,
        "article_mentions": article_count,
        "leader": leader,
    }


@mcp.tool()
def get_emerging_6g_concepts(
    min_frequency: int = 2, include_archive: bool = True
) -> List[dict]:
    """
    Get emerging 6G concepts and technologies mentioned across articles.
    """
    data = load_digest()
    corpus = _get_corpus(data, include_archive=include_archive)

    all_concepts = []
    for article in corpus:
        concepts = (article.get("ai_insights") or {}).get(
            "emerging_concepts", []
        )
        all_concepts.extend(concepts)

    concept_counts = Counter(all_concepts)
    return [
        {"concept": concept, "frequency": count}
        for concept, count in concept_counts.most_common()
        if count >= min_frequency
    ]


@mcp.tool()
def compare_6g_technologies() -> List[dict]:
    """
    Compare all tracked 6G technology domains across Research Intensity (0-5),
    Commercial/Industrial Deployment (0-5), Standardization Influence (0-5),
    Ecosystem Maturity (0-5), and Readiness Quadrant ('Commercial Frontrunner',
    'Early Commercialization', 'Deep Tech / Lab R&D', 'Standards Incubator').
    """
    data = load_digest()
    if data.get("technology_readiness"):
        return data["technology_readiness"]
    return build_technology_readiness(_get_corpus(data, include_archive=True))


@mcp.tool()
def get_imt2030_roadmap(horizon: Optional[str] = None) -> dict:
    """
    Get the structured IMT-2030 Roadmap organized by strategic time horizon:
    'near-term' (2026-2027 Rel-20 Bridge), 'mid-term' (2028-2029 WRC-27 & Rel-21),
    and 'long-term' (2030+ Commercial IMT-2030).
    """
    if horizon is not None:
        norm = normalize_horizon(horizon)
        if horizon not in _VALID_HORIZONS and norm not in _VALID_HORIZONS:
            raise ValueError(
                f"Invalid horizon '{horizon}'. Choose from: {sorted(_VALID_HORIZONS)}"
            )
    data = load_digest()
    roadmap = data.get("horizon_roadmap") or build_horizon_roadmap(
        _get_corpus(data, include_archive=True)
    )
    if horizon:
        key = horizon if horizon in roadmap else normalize_horizon(horizon)
        return {key: roadmap.get(key, {})}
    return roadmap


@mcp.tool()
def get_wrc27_spectrum_watchlist() -> dict:
    """
    Get the WRC-27 Spectrum Policy & 3GPP Working Group Watchlist, including
    high-signal spectrum articles (FR3, 6/7 GHz, sub-THz, Direct-to-Device),
    active 3GPP Working Groups, target releases (Rel-20 / Rel-21), and TDocs.
    """
    data = load_digest()
    if data.get("wrc27_watchlist"):
        return data["wrc27_watchlist"]
    return build_wrc27_watchlist(_get_corpus(data, include_archive=True))


@mcp.tool()
def generate_stakeholder_briefing(
    focus_region: Optional[str] = None,
    category: Optional[str] = None,
) -> str:
    """
    Compile a stakeholder-ready Markdown intelligence report with Technology
    Readiness rankings, WRC-27 spectrum highlights, and top cited 6G signals.
    """
    if focus_region is not None and focus_region not in _VALID_REGIONS:
        raise ValueError(
            f"Invalid focus_region '{focus_region}'. Must be one of: {sorted(_VALID_REGIONS)}"
        )

    data = load_digest()
    corpus = _get_corpus(data, include_archive=True)

    filtered = corpus
    if focus_region:
        filtered = [
            a
            for a in filtered
            if (a.get("ai_insights") or {}).get("source_region") == focus_region
            or (a.get("ai_insights") or {})
            .get("world_power_impact", {})
            .get(focus_region, 0)
            >= 4
        ]
    if category:
        cat_low = category.strip().lower()
        filtered = [
            a
            for a in filtered
            if (
                a.get("category")
                or classify_source_category(a.get("source", ""))
            ).lower()
            == cat_low
        ]

    readiness = build_technology_readiness(filtered)
    watchlist = build_wrc27_watchlist(filtered)

    scope_parts = []
    if focus_region:
        scope_parts.append(f"Region: {focus_region}")
    if category:
        scope_parts.append(f"Sector: {category}")
    scope_label = " | ".join(scope_parts) if scope_parts else "Global Ecosystem"

    lines = [
        f"# 6G Strategic Intelligence Report ({scope_label})",
        f"**Generated Date:** {data.get('date', 'Latest')} | **Signals Analyzed:** {len(filtered)}",
        "",
        "## 1. Technology Readiness Rankings (Lab → Commercial)",
    ]
    if readiness:
        lines.append(
            "| Technology | Signals | Research (0-5) | Deployment (0-5) | Quadrant | Horizon |"
        )
        lines.append("|---|---:|---:|---:|---|---|")
        for r in readiness[:8]:
            lines.append(
                f"| {r['technology']} | {r['article_count']} | {r['avg_research']} | "
                f"{r['avg_deployment']} | {r['quadrant']} | {r['dominant_horizon']} |"
            )
    else:
        lines.append("_No matching technology readiness signals._")

    lines.append("")
    lines.append("## 2. WRC-27 Spectrum & 3GPP Watchlist")
    if watchlist["working_group_activity"]:
        wgs = ", ".join(
            f"**{w['wg']}** ({w['mentions']})"
            for w in watchlist["working_group_activity"][:6]
        )
        lines.append(f"- **Active 3GPP Working Groups:** {wgs}")
    if watchlist["spectrum_signals"]:
        for sig in watchlist["spectrum_signals"][:4]:
            lines.append(
                f"- [{sig['title']}]({sig['link']}) — *{sig['source']}* "
                f"(Spectrum Signal: {sig['spectrum_score']}/5)"
            )

    lines.append("")
    lines.append("## 3. High-Impact 6G Signals")
    top_articles = sorted(
        filtered,
        key=lambda a: (a.get("ai_insights") or {}).get(
            "overall_6g_importance", 0
        ),
        reverse=True,
    )[:8]
    for art in top_articles:
        ai = art.get("ai_insights") or {}
        imp = ai.get("overall_6g_importance", "?")
        lines.append(
            f"- **[{art.get('title', 'Untitled')}]({art.get('link', '#')})** "
            f"({art.get('source', 'Source')} · {art.get('date', '')} · Impact {imp}/10)"
        )
        if ai.get("summary"):
            lines.append(f"  > {ai['summary']}")

    return "\n".join(lines)


# === Resources ===


@mcp.resource("digest://latest")
def get_latest_digest_resource():
    """
    Full latest 6G intelligence digest as a resource.
    """
    try:
        with open(DIGEST_FILE, encoding="utf-8") as f:
            return f.read()
    except Exception:
        return json.dumps({"date": "", "articles": [], "standardization": {}})


# === Run Server ===

if __name__ == "__main__":
    mcp.run()

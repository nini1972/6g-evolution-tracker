"""
Data exporters and v2 intelligence synthesizers for the 6G Evolution Tracker.
Handles JSON export, momentum aggregation, source→target matrix generation,
Technology Readiness Radar, IMT-2030 Horizon Roadmap, and WRC-27 Watchlist.
"""
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from typing import Optional

from config.feeds import classify_source_category

# Cache eviction TTL: entries older than this many days are pruned
CACHE_TTL_DAYS = 180

# Recent articles rolling window parameters (90-day multi-cycle intelligence window)
RECENT_ARTICLES_TTL_DAYS = 90
MAX_RECENT_ARTICLES = 150
MAX_HISTORICAL_LANDMARK_ARTICLES = 250

# Canonical region names used throughout the pipeline
CANONICAL_REGIONS = ["US", "EU", "China", "Japan", "Korea", "India"]

# Maps common AI-generated region name variants to their canonical forms
REGION_ALIASES: dict = {
    "south korea": "Korea",
    "republic of korea": "Korea",
    "s. korea": "Korea",
    "european union": "EU",
    "europe": "EU",
    "eu27": "EU",
    "united states": "US",
    "united states of america": "US",
    "usa": "US",
    "u.s.": "US",
    "u.s.a.": "US",
    "america": "US",
    "peoples republic of china": "China",
    "people's republic of china": "China",
    "prc": "China",
    "mainland china": "China",
}

TOPIC_ALIASES: dict = {
    "ai-native ran": "AI-Native RAN",
    "ai-ran": "AI-Native RAN",
    "network automation": "Network Automation",
    "cloud-edge integration": "Cloud-Edge Integration",
    "ntn": "Non-Terrestrial Networks (NTN)",
    "non-terrestrial networks": "Non-Terrestrial Networks (NTN)",
    "isac": "ISAC (Sensing & Comms)",
    "integrated sensing and communications": "ISAC (Sensing & Comms)",
    "spectrum & policy": "Spectrum & Policy",
    "security & trust fabrics": "Security & Trust Fabrics",
    "quantum-safe networking": "Security & Trust Fabrics",
    "open ran": "Open RAN",
    "device ecosystem": "Device Ecosystem",
    "device_ecosystem": "Device Ecosystem",
    "sustainability": "Sustainability & KVIs",
    "zero-energy devices": "Zero-Energy & Ambient IoT",
    "semantic communications": "Semantic Communications",
    "sub-thz": "Sub-THz & mmWave",
    "terahertz": "Sub-THz & mmWave",
    "millimeter wave": "Sub-THz & mmWave",
    "standardization": "3GPP Standardization",
    "industrial_deployment": "Industrial Deployment",
    "industrial deployment": "Industrial Deployment",
}


def _normalize_region(raw: Optional[str], regions: list) -> Optional[str]:
    """Normalize an AI-generated region name to its canonical form."""
    if not raw:
        return raw
    if raw in regions:
        return raw
    return REGION_ALIASES.get(raw.lower().strip(), raw)


def normalize_horizon(raw: Optional[str]) -> str:
    """Normalize free-form time horizon strings to near-term / mid-term / long-term."""
    if not raw:
        return "mid-term"
    low = str(raw).lower().strip()
    if "near" in low or "short" in low or "2026" in low or "2027" in low:
        return "near-term"
    if "long" in low or "2030" in low or "beyond" in low:
        return "long-term"
    return "mid-term"


def normalize_topic(raw: str) -> str:
    """Normalize a 6G topic tag into a clean display label."""
    cleaned = str(raw).strip().replace("_", " ")
    key = cleaned.lower()
    if key in TOPIC_ALIASES:
        return TOPIC_ALIASES[key]
    return cleaned.title() if cleaned.islower() else cleaned


def normalize_release(raw: Optional[str]) -> str:
    """Normalize 3GPP target release strings (e.g. 'Release 21' -> 'Rel-21')."""
    if not raw:
        return ""
    s = str(raw).strip()
    m = re.search(r"(?:rel(?:ease)?[\s\-]*)(\d{2})", s, re.IGNORECASE)
    if m:
        if "beyond" in s.lower():
            return f"Beyond Rel-{m.group(1)}"
        return f"Rel-{m.group(1)}"
    return s


def enrich_article_metadata(article: dict) -> dict:
    """Ensure portable article dict carries normalized category & horizon metadata."""
    enriched = dict(article)
    if not enriched.get("category"):
        enriched["category"] = classify_source_category(enriched.get("source", ""))
    ai = enriched.get("ai_insights")
    if isinstance(ai, dict):
        enriched["time_horizon"] = normalize_horizon(ai.get("time_horizon"))
    elif not enriched.get("time_horizon"):
        enriched["time_horizon"] = "mid-term"
    return enriched


def _classify_quadrant(avg_research: float, avg_deployment: float) -> str:
    """Classify a 6G technology domain into a Lab-to-Commercial readiness quadrant."""
    if avg_deployment >= 3.0 and avg_research >= 2.8:
        return "Commercial Frontrunner"
    if avg_deployment >= 3.0:
        return "Early Commercialization"
    if avg_research >= 3.5:
        return "Deep Tech / Lab R&D"
    return "Standards Incubator"


def build_technology_readiness(articles: list) -> list[dict]:
    """
    Compute the 6G Technology Readiness Matrix across tracked technology domains.
    Maps Research Intensity (X) vs Industrial Deployment (Y) + Standardization & Importance.
    """
    buckets: dict[str, list[dict]] = defaultdict(list)

    for article in articles:
        ai = article.get("ai_insights")
        if not isinstance(ai, dict) or not ai.get("is_6g_relevant", True):
            continue
        raw_topics = ai.get("6g_topics") or []
        seen_for_article = set()
        for raw_t in raw_topics:
            if not raw_t:
                continue
            canon = normalize_topic(raw_t)
            if canon in ("3GPP Standardization", "Industrial Deployment"):
                continue
            if canon not in seen_for_article:
                seen_for_article.add(canon)
                buckets[canon].append(article)

    results: list[dict] = []
    for tech, items in buckets.items():
        n = len(items)
        res_vals = []
        dep_vals = []
        std_vals = []
        eco_vals = []
        imp_vals = []
        horizons: Counter = Counter()

        for art in items:
            ai = art.get("ai_insights") or {}
            dims = ai.get("impact_dimensions") or {}
            res_vals.append(float(dims.get("research_intensity", 0)))
            dep_vals.append(float(dims.get("industrial_deployment", 0)))
            std_vals.append(float(dims.get("standardization_influence", 0)))
            eco_vals.append(float(dims.get("ecosystem_maturity", 0)))
            imp_vals.append(float(ai.get("overall_6g_importance", 0)))
            horizons[normalize_horizon(ai.get("time_horizon"))] += 1

        avg_res = round(sum(res_vals) / n, 2) if n else 0.0
        avg_dep = round(sum(dep_vals) / n, 2) if n else 0.0
        avg_std = round(sum(std_vals) / n, 2) if n else 0.0
        avg_eco = round(sum(eco_vals) / n, 2) if n else 0.0
        avg_imp = round(sum(imp_vals) / n, 2) if n else 0.0
        dom_horizon = horizons.most_common(1)[0][0] if horizons else "mid-term"

        results.append(
            {
                "technology": tech,
                "article_count": n,
                "avg_research": avg_res,
                "avg_deployment": avg_dep,
                "avg_standardization": avg_std,
                "avg_ecosystem": avg_eco,
                "avg_importance": avg_imp,
                "quadrant": _classify_quadrant(avg_res, avg_dep),
                "dominant_horizon": dom_horizon,
            }
        )

    results.sort(key=lambda r: (r["article_count"], r["avg_importance"]), reverse=True)
    return results


def build_horizon_roadmap(articles: list) -> dict:
    """
    Organize 6G intelligence signals into the 3 strategic IMT-2030 time horizons:
    near-term (2026–2027), mid-term (2028–2029), and long-term (2030+).
    """
    horizon_meta = {
        "near-term": {
            "label": "Near-Term (2026–2027)",
            "phase": "5G-Advanced & 3GPP Rel-20 Bridge",
            "article_count": 0,
            "top_technologies": [],
            "leading_regions": [],
            "milestones": [],
        },
        "mid-term": {
            "label": "Mid-Term (2028–2029)",
            "phase": "WRC-27 Spectrum & Rel-21 6G Freeze",
            "article_count": 0,
            "top_technologies": [],
            "leading_regions": [],
            "milestones": [],
        },
        "long-term": {
            "label": "Long-Term (2030+)",
            "phase": "Commercial IMT-2030 Native Era",
            "article_count": 0,
            "top_technologies": [],
            "leading_regions": [],
            "milestones": [],
        },
    }

    grouped: dict[str, list[dict]] = defaultdict(list)
    for article in articles:
        ai = article.get("ai_insights")
        if not isinstance(ai, dict) or not ai.get("is_6g_relevant", True):
            continue
        h = normalize_horizon(ai.get("time_horizon"))
        grouped[h].append(article)

    for h_key, bucket_info in horizon_meta.items():
        items = grouped.get(h_key, [])
        bucket_info["article_count"] = len(items)
        if not items:
            continue

        tech_counter: Counter = Counter()
        reg_counter: Counter = Counter()
        for art in items:
            ai = art.get("ai_insights") or {}
            for t in ai.get("6g_topics") or []:
                canon = normalize_topic(t)
                if canon not in ("3GPP Standardization", "Industrial Deployment"):
                    tech_counter[canon] += 1
            reg = _normalize_region(ai.get("source_region"), CANONICAL_REGIONS)
            if reg in CANONICAL_REGIONS:
                reg_counter[reg] += 1

        bucket_info["top_technologies"] = [t for t, _ in tech_counter.most_common(4)]
        bucket_info["leading_regions"] = [r for r, _ in reg_counter.most_common(3)]

        ranked = sorted(
            items,
            key=lambda a: (
                (a.get("ai_insights") or {}).get("overall_6g_importance", 0),
                a.get("score", 0),
            ),
            reverse=True,
        )
        bucket_info["milestones"] = [
            {
                "article_id": a.get("article_id", ""),
                "title": a.get("title", ""),
                "source": a.get("source", ""),
                "date": a.get("date", ""),
                "importance": (a.get("ai_insights") or {}).get(
                    "overall_6g_importance", 0
                ),
                "link": a.get("link", ""),
            }
            for a in ranked[:4]
        ]

    return horizon_meta


def build_wrc27_watchlist(articles: list) -> dict:
    """
    Aggregate WRC-27 spectrum policy signals and 3GPP Working Group / Release
    references extracted across the article corpus.
    """
    wg_counts: Counter = Counter()
    release_counts: Counter = Counter()
    spectrum_signals: list[dict] = []
    tdocs: set[str] = set()
    work_items: set[str] = set()

    spectrum_keywords = (
        "wrc-27",
        "wrc27",
        "fr3",
        "7 ghz",
        "6 ghz",
        "upper 6",
        "cmwave",
        "sub-thz",
        "terahertz",
        "mmwave",
        "millimeter wave",
        "spectrum",
        "direct-to-device",
        "d2d",
        "itu",
    )

    for article in articles:
        ai = article.get("ai_insights")
        if not isinstance(ai, dict) or not ai.get("is_6g_relevant", True):
            continue

        sc = ai.get("standardization_context") or {}
        for wg in sc.get("working_groups") or []:
            if wg:
                wg_counts[str(wg).strip().upper()] += 1
        rel = normalize_release(sc.get("target_release"))
        if rel:
            release_counts[rel] += 1
        for td in sc.get("tdoc_refs") or []:
            if td:
                tdocs.add(str(td).strip())
        for wi in sc.get("work_items") or []:
            if wi:
                work_items.add(str(wi).strip())

        dims = ai.get("impact_dimensions") or {}
        spec_score = float(dims.get("spectrum_policy_signal", 0))
        blob = f"{article.get('title', '')} {ai.get('summary', '')}".lower()
        has_spec_kw = any(kw in blob for kw in spectrum_keywords)

        if spec_score >= 3 or (spec_score >= 2 and has_spec_kw):
            spectrum_signals.append(
                {
                    "article_id": article.get("article_id", ""),
                    "title": article.get("title", ""),
                    "source": article.get("source", ""),
                    "region": _normalize_region(
                        ai.get("source_region"), CANONICAL_REGIONS
                    )
                    or "Global",
                    "date": article.get("date", ""),
                    "spectrum_score": int(spec_score),
                    "importance": int(ai.get("overall_6g_importance", 0)),
                    "target_release": rel,
                    "summary": ai.get("summary", ""),
                    "link": article.get("link", ""),
                }
            )

    spectrum_signals.sort(
        key=lambda s: (s["spectrum_score"], s["importance"], s["date"]),
        reverse=True,
    )

    return {
        "working_group_activity": [
            {"wg": wg, "mentions": count} for wg, count in wg_counts.most_common(8)
        ],
        "target_releases": [
            {"release": r, "count": c} for r, c in release_counts.most_common(6)
        ],
        "tdoc_refs": sorted(tdocs)[:20],
        "work_items": sorted(work_items)[:20],
        "spectrum_signals": spectrum_signals[:10],
    }


def export_to_json(
    all_entries: list,
    date: str,
    standardization_data: Optional[dict] = None,
    output_file: str = "latest_digest.json",
    executive_briefing: Optional[str] = None,
    archive_articles: Optional[list] = None,
) -> None:
    """Export processed entries + v2 strategic analytics to latest_digest.json."""
    enriched_entries = [enrich_article_metadata(a) for a in all_entries]
    output_data: dict = {"date": date, "articles": enriched_entries}

    if standardization_data:
        output_data["standardization"] = standardization_data

    if executive_briefing:
        output_data["executive_briefing"] = executive_briefing

    # Build analytical views over the full rolling 90-day archive when available
    corpus = (
        [enrich_article_metadata(a) for a in archive_articles]
        if archive_articles
        else enriched_entries
    )
    if archive_articles is not None:
        output_data["archive_articles"] = corpus

    output_data["technology_readiness"] = build_technology_readiness(corpus)
    output_data["horizon_roadmap"] = build_horizon_roadmap(corpus)
    output_data["wrc27_watchlist"] = build_wrc27_watchlist(corpus)

    try:
        with open(output_file, "w", encoding="utf-8") as f:
            json.dump(output_data, f, indent=2)
        print(f"📊 JSON data exported to {output_file}")
    except Exception as e:
        print(f"❌ JSON export failed: {e}")


def aggregate_momentum(
    articles: list,
    output_file: str = "momentum_data.json",
) -> None:
    """Compute region-specific 6G momentum per quarterly time window.

    Results are accumulated across pipeline runs: entries for past quarters are
    preserved while the current quarter's data is updated as new articles arrive.
    """
    regions = CANONICAL_REGIONS
    aggregation: dict = {}  # region -> quarter -> metrics

    for article in articles:
        ai = article.get("ai_insights")
        if not ai or not ai.get("is_6g_relevant"):
            continue

        src_region = _normalize_region(ai.get("source_region"), regions)
        if src_region not in regions:
            continue

        try:
            article_date = datetime.strptime(article["date"], "%Y-%m-%d")
            quarter = f"{article_date.year}-Q{(article_date.month - 1) // 3 + 1}"
        except Exception:
            quarter = "unknown"

        dimensions = ai.get("impact_dimensions", {})
        importance = ai.get("overall_6g_importance", 1)

        dim_values = [v for v in dimensions.values() if isinstance(v, (int, float))]
        article_momentum = sum(dim_values) / len(dim_values) if dim_values else 0

        aggregation.setdefault(src_region, {})
        aggregation[src_region].setdefault(
            quarter,
            {
                "research_intensity": [],
                "standardization_influence": [],
                "industrial_deployment": [],
                "spectrum_policy_signal": [],
                "ecosystem_maturity": [],
                "momenta": [],
            },
        )

        bucket = aggregation[src_region][quarter]
        bucket["momenta"].append((article_momentum, importance))
        for dim in bucket:
            if dim == "momenta":
                continue
            val = dimensions.get(dim, 0)
            bucket[dim].append((val, importance))

    # Compute weighted averages for the current run's articles
    new_data: dict = {}  # (region, quarter) -> entry
    for region, quarters in aggregation.items():
        for quarter, metrics in quarters.items():
            entry: dict = {"region": region, "time_window": quarter}

            if metrics["momenta"]:
                total = sum(m * w for m, w in metrics["momenta"])
                weight = sum(w for _, w in metrics["momenta"])
                entry["momentum_score"] = round(total / weight, 2)
            else:
                entry["momentum_score"] = 0

            for dim, values in metrics.items():
                if dim == "momenta":
                    continue
                if values:
                    total = sum(v * w for v, w in values)
                    weight = sum(w for _, w in values)
                    entry[dim] = round(total / weight, 2)
                else:
                    entry[dim] = 0

            new_data[(region, quarter)] = entry

    # Load existing persisted momentum entries so that past quarters are not lost
    existing_data: dict = {}  # (region, quarter) -> entry
    try:
        with open(output_file, "r", encoding="utf-8") as f:
            existing_list = json.load(f)
            if isinstance(existing_list, list):
                for e in existing_list:
                    existing_data[(e["region"], e["time_window"])] = e
    except Exception:
        pass

    # Merge: existing entries preserved; new entries overwrite for updated quarters
    merged = {**existing_data, **new_data}
    final_data = list(merged.values())

    with open(output_file, "w", encoding="utf-8") as f:
        json.dump(final_data, f, indent=2)

    print(
        f"📈 Region-specific momentum aggregated for {len(final_data)} "
        "region-quarter windows."
    )


def generate_source_target_matrix(
    articles: list,
    matrix_file: str = "source_target_matrix.json",
) -> dict:
    """Build / update the weighted Source→Target region influence matrix."""
    regions = CANONICAL_REGIONS

    # Load previous matrix for cumulative influence
    try:
        with open(matrix_file, "r", encoding="utf-8") as f:
            matrix = json.load(f)
    except Exception:
        matrix = {src: {tgt: 0 for tgt in regions} for src in regions}

    # Ensure all canonical regions are present (handles first-run or legacy files)
    for src in regions:
        matrix.setdefault(src, {tgt: 0 for tgt in regions})
        for tgt in regions:
            matrix[src].setdefault(tgt, 0)

    region_article_counts: dict = {r: 0 for r in regions}

    for article in articles:
        ai = article.get("ai_insights")
        if not ai or not ai.get("is_6g_relevant"):
            continue

        source_region = _normalize_region(ai.get("source_region"), regions)
        if source_region not in regions:
            continue

        region_article_counts[source_region] += 1
        wp_impact = ai.get("world_power_impact", {})
        importance = ai.get("overall_6g_importance", 1)

        for target_region, score in wp_impact.items():
            norm_target = _normalize_region(target_region, regions)
            if norm_target in regions and score > 0:
                matrix[source_region][norm_target] += score * importance

    with open(matrix_file, "w", encoding="utf-8") as f:
        json.dump(matrix, f, indent=2)

    print("🌐 Weighted Source→Target matrix updated.")
    print("   Articles attributed per region this run:")
    for region, count in region_article_counts.items():
        print(f"     {region}: {count}")

    return matrix


def update_historical_intelligence(
    standardization_data: Optional[dict],
    matrix: dict,
    date: str,
    output_file: str = "historical_intelligence.json",
    articles: Optional[list] = None,
) -> None:
    """Append today's standardization snapshot and matrix snapshot to the
    historical intelligence file, and optionally persist landmark high-impact
    articles (importance >= 8) when *articles* is provided.
    """
    try:
        with open(output_file, "r", encoding="utf-8") as f:
            hist: dict = json.load(f)
    except FileNotFoundError:
        hist = {
            "articles": [],
            "standardization_snapshots": [],
            "matrix_snapshots": [],
        }
    except json.JSONDecodeError as e:
        print(f"⚠️  historical_intelligence.json is corrupt and will be reset: {e}")
        hist = {
            "articles": [],
            "standardization_snapshots": [],
            "matrix_snapshots": [],
        }

    hist.setdefault("articles", [])
    hist.setdefault("standardization_snapshots", [])
    hist.setdefault("matrix_snapshots", [])

    # Optionally merge landmark breakthroughs (importance >= 8) into long-term memory
    if articles:
        existing_by_id = {
            a["article_id"]: a
            for a in hist["articles"]
            if isinstance(a, dict) and "article_id" in a
        }
        preserved_legacy = [
            a
            for a in hist["articles"]
            if not (isinstance(a, dict) and "article_id" in a)
        ]
        for art in articles:
            ai = art.get("ai_insights")
            if (
                isinstance(ai, dict)
                and ai.get("overall_6g_importance", 0) >= 8
                and "article_id" in art
            ):
                existing_by_id[art["article_id"]] = enrich_article_metadata(art)

        merged_landmarks = sorted(
            existing_by_id.values(),
            key=lambda a: a.get("date", ""),
            reverse=True,
        )[:MAX_HISTORICAL_LANDMARK_ARTICLES]
        hist["articles"] = preserved_legacy + merged_landmarks

    # Append standardization snapshot (idempotent by date)
    existing_std_dates = {s["date"] for s in hist["standardization_snapshots"]}
    if standardization_data and date not in existing_std_dates:
        hist["standardization_snapshots"].append(
            {"date": date, "data": standardization_data}
        )

    # Append matrix snapshot (idempotent by date)
    existing_matrix_dates = {s["date"] for s in hist["matrix_snapshots"]}
    if date not in existing_matrix_dates:
        hist["matrix_snapshots"].append({"date": date, "matrix": matrix})

    try:
        with open(output_file, "w", encoding="utf-8") as f:
            json.dump(hist, f, indent=2)
        print(f"📚 Historical intelligence updated (date: {date}).")
    except Exception as e:
        print(f"❌ Failed to write historical intelligence: {e}")


def update_recent_articles(
    new_articles: list,
    output_file: str = "recent_articles.json",
) -> list:
    """
    Maintain a rolling window of recent articles (last RECENT_ARTICLES_TTL_DAYS days,
    capped at MAX_RECENT_ARTICLES entries).
    """
    existing: list = []
    try:
        with open(output_file, "r", encoding="utf-8") as f:
            data = json.load(f)
            if isinstance(data, list):
                existing = data
    except Exception:
        pass

    # Merge: newer articles (by article_id) take precedence
    by_id: dict = {
        a["article_id"]: enrich_article_metadata(a)
        for a in existing
        if "article_id" in a
    }
    for article in new_articles:
        if "article_id" in article:
            by_id[article["article_id"]] = enrich_article_metadata(article)

    # Prune entries older than the TTL
    cutoff = (
        datetime.now() - timedelta(days=RECENT_ARTICLES_TTL_DAYS)
    ).strftime("%Y-%m-%d")
    merged = [
        a for a in by_id.values() if a.get("date", "0000-00-00") >= cutoff
    ]

    # Keep only the most recent MAX_RECENT_ARTICLES
    merged.sort(key=lambda a: a.get("date", ""), reverse=True)
    merged = merged[:MAX_RECENT_ARTICLES]

    try:
        with open(output_file, "w", encoding="utf-8") as f:
            json.dump(merged, f, indent=2)
        print(f"📰 Recent articles history updated ({len(merged)} entries).")
    except Exception as e:
        print(f"❌ Failed to write recent articles history: {e}")

    return merged


def evict_stale_cache(cache: dict, ttl_days: int = CACHE_TTL_DAYS) -> dict:
    """
    Remove cache entries older than *ttl_days* days.
    Each cache entry is expected to have a ``processed_date`` field (YYYY-MM-DD).
    Returns the pruned cache dict.
    """
    cutoff = datetime.now().date()
    to_delete = []
    for url_hash, meta in cache.items():
        processed = meta.get("processed_date", "")
        try:
            entry_date = datetime.strptime(processed, "%Y-%m-%d").date()
            age = (cutoff - entry_date).days
            if age > ttl_days:
                to_delete.append(url_hash)
        except Exception:
            # Keep entries with unparseable dates
            pass

    for key in to_delete:
        del cache[key]

    if to_delete:
        print(
            f"🗑️  Evicted {len(to_delete)} stale cache entries (>{ttl_days} days old)."
        )

    return cache

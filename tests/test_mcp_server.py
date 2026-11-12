"""Unit tests for api.mcp_server input validation."""
import pytest
import sys
import os

# Ensure the project root is on sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))


def test_get_latest_6g_news_clamps_min_importance(monkeypatch):
    """min_importance outside 0-10 should be clamped, not error."""
    import api.mcp_server as srv

    monkeypatch.setattr(srv, "load_digest", lambda: {"articles": []})

    # Should not raise
    result = srv.get_latest_6g_news(min_importance=-5)
    assert result == []

    result = srv.get_latest_6g_news(min_importance=999)
    assert result == []


def test_get_latest_6g_news_rejects_invalid_region(monkeypatch):
    import api.mcp_server as srv

    monkeypatch.setattr(srv, "load_digest", lambda: {"articles": []})

    with pytest.raises(ValueError, match="Invalid region"):
        srv.get_latest_6g_news(region="Mars")


def test_get_latest_6g_news_valid_region(monkeypatch):
    import api.mcp_server as srv

    monkeypatch.setattr(srv, "load_digest", lambda: {"articles": []})

    # Should not raise for valid region
    result = srv.get_latest_6g_news(region="US")
    assert result == []


def test_search_6g_topics_truncates_long_topic(monkeypatch):
    import api.mcp_server as srv

    monkeypatch.setattr(srv, "load_digest", lambda: {"articles": []})

    long_topic = "a" * 200  # exceeds _MAX_TOPIC_LENGTH = 100
    result = srv.search_6g_topics(topic=long_topic)
    assert result == []


def test_search_6g_topics_clamps_min_importance(monkeypatch):
    import api.mcp_server as srv

    monkeypatch.setattr(srv, "load_digest", lambda: {"articles": []})

    result = srv.search_6g_topics(topic="6G", min_importance=999)
    assert result == []


def test_v2_mcp_tools(monkeypatch):
    import api.mcp_server as srv

    fake_digest = {
        "date": "2026-11-11",
        "articles": [],
        "archive_articles": [
            {
                "article_id": "x1",
                "source": "Ericsson",
                "category": "Vendor & Carrier Trials",
                "title": "6G WRC-27 spectrum test",
                "link": "https://example.com/x1",
                "date": "2026-11-10",
                "ai_insights": {
                    "is_6g_relevant": True,
                    "source_region": "EU",
                    "summary": "Testing FR3 spectrum.",
                    "overall_6g_importance": 8,
                    "6g_topics": ["AI-native RAN"],
                    "impact_dimensions": {
                        "research_intensity": 4,
                        "standardization_influence": 4,
                        "industrial_deployment": 4,
                        "spectrum_policy_signal": 4,
                        "ecosystem_maturity": 4,
                    },
                    "time_horizon": "mid-term",
                    "world_power_impact": {"EU": 5, "US": 3},
                    "standardization_context": {
                        "working_groups": ["RAN1"],
                        "target_release": "Rel-21",
                    },
                },
            }
        ],
    }
    monkeypatch.setattr(srv, "load_digest", lambda: fake_digest)

    techs = srv.compare_6g_technologies()
    assert len(techs) == 1
    assert techs[0]["technology"] == "AI-Native RAN"

    rm = srv.get_imt2030_roadmap(horizon="mid-term")
    assert "mid-term" in rm
    assert rm["mid-term"]["article_count"] == 1

    wl = srv.get_wrc27_spectrum_watchlist()
    assert len(wl["spectrum_signals"]) == 1

    report = srv.generate_stakeholder_briefing(focus_region="EU")
    assert "6G Strategic Intelligence Report" in report
    assert "AI-Native RAN" in report

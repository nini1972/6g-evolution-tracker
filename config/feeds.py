"""
RSS feed sources to monitor for 6G news and research.
Organised by category for better coverage of the 6G ecosystem.
Add or remove entries here without touching core pipeline logic.
"""

FEEDS = {
    # === Telecom Equipment Vendors ===
    "Ericsson": "https://feeds.feedburner.com/ericsson/feeds/newscenter",
    "Nokia": "https://www.nokia.com/newsroom/feed/en-us/",
    "Thales": "https://www.thalesgroup.com/en/rss.xml",
    "NEC Global": "https://www.nec.com/en/press/rss.xml",  # Japan: NEC R&D and enterprise tech

    # === Research & Academia ===
    "MDPI Engineering": "https://www.mdpi.com/rss",
    "IEEE Spectrum": "https://spectrum.ieee.org/feeds/feed.rss",
    "ArXiv CS Networking": (
        "https://export.arxiv.org/api/query?"
        "search_query=cat:cs.NI+AND+all:6G&sortBy=submittedDate&sortOrder=descending&max_results=25"
    ),
    "ETRI Journal": "https://onlinelibrary.wiley.com/feed/22337326/most-recent",  # Korea: ETRI

    # === Regional Initiatives, Spectrum Policy & Alliances ===
    "Next G Alliance": "https://www.nextgalliance.org/feed/",  # North America 6G initiative
    "SNS JU": "https://smart-networks.europa.eu/feed/",  # EU Smart Networks Joint Undertaking
    "GSMA Newsroom": "https://www.gsma.com/newsroom/feed/",  # Global industry body
    "ITU & WRC-27": (
        "https://news.google.com/rss/search?"
        "q=ITU+%22IMT-2030%22+OR+%22WRC-27%22+OR+%226G+spectrum%22&hl=en-US&gl=US&ceid=US:en"
    ),
    "Bharat 6G India": (
        "https://news.google.com/rss/search?"
        "q=%22Bharat+6G%22+OR+(%22TSDSI%22+6G)+OR+(%22India%22+%226G+Alliance%22)&hl=en-US&gl=US&ceid=US:en"
    ),

    # === Asia-Pacific Operators & Ecosystems ===
    "Samsung Newsroom": "https://news.samsung.com/global/feed",  # Korea: Samsung R&D & networks
    "SK Telecom News": "https://news.sktelecom.com/feed",  # Korea: SK Telecom operator news
    "Japan 6G Ecosystem": (
        "https://news.google.com/rss/search?"
        "q=(%22NTT+DOCOMO%22+OR+%22IOWN%22+OR+%22KDDI%22+OR+%22SoftBank%22+OR+%22NICT%22)+6G"
        "&hl=en-US&gl=US&ceid=US:en"
    ),
    "China 6G Ecosystem": (
        "https://news.google.com/rss/search?"
        "q=(%22China+Mobile%22+OR+%22Huawei%22+OR+%22ZTE%22+OR+%22Purple+Mountain%22)+6G"
        "&hl=en-US&gl=US&ceid=US:en"
    ),

    # === Telecom Industry News ===
    "6GWorld": "https://www.6gworld.com/feed/",
    "RCR Wireless": "https://www.rcrwireless.com/feed",
    "Fierce Wireless": "https://www.fiercewireless.com/rss/xml",
    "Mobile World Live": "https://www.mobileworldlive.com/feed/",
    "Light Reading": "https://www.lightreading.com/rss.xml",
    "ZDNet 5G": "https://www.zdnet.com/topic/5g/rss.xml",
}

# Source category taxonomy used for balanced dashboard tabs & stakeholder briefings
CATEGORY_VENDORS = "Vendor & Carrier Trials"
CATEGORY_RESEARCH = "Academic Research"
CATEGORY_POLICY = "Policy & Alliances"
CATEGORY_MEDIA = "Industry Media"

SOURCE_CATEGORIES = {
    "Ericsson": CATEGORY_VENDORS,
    "Nokia": CATEGORY_VENDORS,
    "Thales": CATEGORY_VENDORS,
    "NEC Global": CATEGORY_VENDORS,
    "Samsung Newsroom": CATEGORY_VENDORS,
    "SK Telecom News": CATEGORY_VENDORS,
    "Japan 6G Ecosystem": CATEGORY_VENDORS,
    "China 6G Ecosystem": CATEGORY_VENDORS,
    "MDPI Engineering": CATEGORY_RESEARCH,
    "IEEE Spectrum": CATEGORY_RESEARCH,
    "ArXiv CS Networking": CATEGORY_RESEARCH,
    "ETRI Journal": CATEGORY_RESEARCH,
    "Next G Alliance": CATEGORY_POLICY,
    "SNS JU": CATEGORY_POLICY,
    "GSMA Newsroom": CATEGORY_POLICY,
    "ITU & WRC-27": CATEGORY_POLICY,
    "Bharat 6G India": CATEGORY_POLICY,
    "6GWorld": CATEGORY_MEDIA,
    "RCR Wireless": CATEGORY_MEDIA,
    "Fierce Wireless": CATEGORY_MEDIA,
    "Mobile World Live": CATEGORY_MEDIA,
    "Light Reading": CATEGORY_MEDIA,
    "ZDNet 5G": CATEGORY_MEDIA,
}


def classify_source_category(source: str) -> str:
    """Return the intelligence category for a feed source name."""
    if source in SOURCE_CATEGORIES:
        return SOURCE_CATEGORIES[source]
    s_low = (source or "").lower()
    if any(k in s_low for k in ("arxiv", "ieee", "mdpi", "journal", "etri")):
        return CATEGORY_RESEARCH
    if any(k in s_low for k in ("alliance", "sns", "itu", "wrc", "gsma", "bharat")):
        return CATEGORY_POLICY
    if any(k in s_low for k in ("nokia", "ericsson", "samsung", "nec", "thales", "telecom")):
        return CATEGORY_VENDORS
    return CATEGORY_MEDIA


# Sources whose primary language is not English.
# Entries from these sources bypass the English keyword filter and are sent
# directly to the AI for relevance screening (is_6g_relevant gate).
SOURCE_LANGUAGE = {
    # Add non-English sources here as they are discovered, e.g.:
    # "CAICT": "zh",      # Chinese
    # "IMT-2030": "zh",   # Chinese
    # "KDDI": "ja",       # Japanese
}

# 🔍 Keywords with weighted priorities
# English keywords (scored +3 for high, +2 for medium)
HIGH_PRIORITY = ["IMT-2030", "AI-native", "terahertz", "6G"]
MEDIUM_PRIORITY = [
    "radio spectrum",
    "6G architecture",
    "Release 21",
    "millimeter wave",
    "sub-THz",
    "WRC-27",
    "AI-RAN",
    "ISAC",
    "FR3",
    "Direct-to-Device",
]

# Multilingual keyword aliases — allow non-English articles that slip through
# to score above the relevance threshold even without English keywords.
HIGH_PRIORITY_INTL = [
    # Chinese
    "第六代移动",   # 6th-generation mobile (Chinese)
    "六代移动通信",  # 6G mobile communications (Chinese)
    # Korean
    "6세대",        # 6th generation (Korean)
    # Japanese
    "第6世代",       # 6th generation (Japanese)
    "第六世代",      # 6th generation alt (Japanese)
]

MEDIUM_PRIORITY_INTL = [
    "移动通信",  # mobile communications (Chinese simplified)
    "이동통신",  # mobile communications (Korean)
    "移動通信",  # mobile communications (Japanese / traditional Chinese)
]

// Chart Global Defaults
if (window.Chart) {
    Chart.defaults.color = '#94a3b8';
    Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.1)';
    Chart.defaults.font.family = 'Inter';
}

// ---------------------------------------------------------------------------
// State & Chart Registry
// ---------------------------------------------------------------------------
let latestArticles = [];
let archiveArticles = [];
let allArticles = [];
let currentScope = 'archive'; // 'archive' | 'latest'
let activeCategory = 'all';
let activeTagFilter = ''; // Concept or Technology tag clicked by user
let digestPayload = {};
let loadedMomentumData = [];
let chartInstances = {};

const REGIONS = ["US", "EU", "China", "Japan", "Korea", "India"];
const REGION_COLORS = {
    "US":     "rgba( 59, 130, 246, 0.8)",
    "EU":     "rgba( 16, 185, 129, 0.8)",
    "China":  "rgba(239,  68,  68, 0.8)",
    "Japan":  "rgba(245, 158,  11, 0.8)",
    "Korea":  "rgba(139,  92, 246, 0.8)",
    "India":  "rgba(236,  72, 153, 0.8)",
};

const QUADRANT_COLORS = {
    "Commercial Frontrunner": "rgba(16, 185, 129, 0.85)",
    "Early Commercialization": "rgba(0, 242, 255, 0.85)",
    "Deep Tech / Lab R&D": "rgba(139, 92, 246, 0.85)",
    "Standards Incubator": "rgba(251, 191, 36, 0.85)",
};

// DOM Elements
const articlesGrid = document.getElementById('articles-grid');
const lastUpdateBadge = document.getElementById('last-update');
const sourceFilter = document.getElementById('source-filter');
const regionFilter = document.getElementById('region-filter');
const horizonFilter = document.getElementById('horizon-filter');
const searchInput = document.getElementById('search');
const activeFilterBar = document.getElementById('active-filter-bar');
const modal = document.getElementById('modal');
const modalBody = document.getElementById('modal-body');
const modalClose = document.getElementById('modal-close');

// ---------------------------------------------------------------------------
// Helpers & Normalization
// ---------------------------------------------------------------------------
function destroyChart(key) {
    if (chartInstances[key]) {
        try { chartInstances[key].destroy(); } catch (_) {}
        delete chartInstances[key];
    }
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safeUrl(url) {
    try {
        const parsed = new URL(url);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return url;
        }
    } catch (_) {}
    return '#';
}

function getRegionFlag(region) {
    const flags = { "US": "🇺🇸", "EU": "🇪🇺", "China": "🇨🇳", "Japan": "🇯🇵", "Korea": "🇰🇷", "India": "🇮🇳" };
    return flags[region] || "🌍";
}

function inferCategory(source) {
    const s = (source || '').toLowerCase();
    if (s.includes('arxiv') || s.includes('ieee') || s.includes('mdpi') || s.includes('etri') || s.includes('journal')) {
        return 'Academic Research';
    }
    if (s.includes('alliance') || s.includes('sns') || s.includes('itu') || s.includes('wrc') || s.includes('gsma') || s.includes('bharat')) {
        return 'Policy & Alliances';
    }
    if (s.includes('nokia') || s.includes('ericsson') || s.includes('samsung') || s.includes('nec') || s.includes('thales') || s.includes('telecom') || s.includes('ecosystem')) {
        return 'Vendor & Carrier Trials';
    }
    return 'Industry Media';
}

function normalizeHorizon(raw) {
    if (!raw) return 'mid-term';
    const low = String(raw).toLowerCase();
    if (low.includes('near') || low.includes('short') || low.includes('2026') || low.includes('2027')) return 'near-term';
    if (low.includes('long') || low.includes('2030') || low.includes('beyond')) return 'long-term';
    return 'mid-term';
}

function normalizeArticle(a) {
    const category = a.category || inferCategory(a.source);
    const horizon = a.time_horizon || normalizeHorizon(a.ai_insights?.time_horizon);
    return { ...a, category, time_horizon: horizon };
}

// ---------------------------------------------------------------------------
// Filtering & Cross-Highlighting
// ---------------------------------------------------------------------------
function getFilteredArticles() {
    const term = searchInput ? searchInput.value.trim().toLowerCase() : '';
    const src = sourceFilter ? sourceFilter.value : 'all';
    const reg = regionFilter ? regionFilter.value : 'all';
    const hor = horizonFilter ? horizonFilter.value : 'all';
    const tagLow = activeTagFilter ? activeTagFilter.toLowerCase() : '';

    return allArticles.filter(article => {
        if (activeCategory !== 'all' && article.category !== activeCategory) return false;
        if (src !== 'all' && article.source !== src) return false;

        if (reg !== 'all') {
            const artReg = article.ai_insights?.source_region || article.source_region || '';
            const wpScore = article.ai_insights?.world_power_impact?.[reg] || 0;
            if (artReg !== reg && wpScore < 4) return false;
        }

        if (hor !== 'all' && article.time_horizon !== hor) return false;

        if (tagLow) {
            const topics = (article.ai_insights?.['6g_topics'] || []).join(' ').toLowerCase();
            const concepts = (article.ai_insights?.emerging_concepts || []).join(' ').toLowerCase();
            const title = (article.title || '').toLowerCase();
            if (!topics.includes(tagLow) && !concepts.includes(tagLow) && !title.includes(tagLow)) {
                return false;
            }
        }

        if (term) {
            const title = (article.title || '').toLowerCase();
            const summary = (article.ai_insights?.summary || article.summary || '').toLowerCase();
            const topics = (article.ai_insights?.['6g_topics'] || []).join(' ').toLowerCase();
            const concepts = (article.ai_insights?.emerging_concepts || []).join(' ').toLowerCase();
            if (!title.includes(term) && !summary.includes(term) && !topics.includes(term) && !concepts.includes(term)) {
                return false;
            }
        }

        return true;
    });
}

function setTagFilter(tag) {
    activeTagFilter = activeTagFilter === tag ? '' : tag;
    renderActiveFilterBar();
    renderConceptsPanel(allArticles);
    filterAndRender();
    if (activeTagFilter) {
        const explorer = document.getElementById('explorer-section');
        if (explorer) explorer.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function renderActiveFilterBar() {
    if (!activeFilterBar) return;
    if (!activeTagFilter) {
        activeFilterBar.style.display = 'none';
        activeFilterBar.innerHTML = '';
        return;
    }
    activeFilterBar.style.display = 'flex';
    activeFilterBar.innerHTML = `
        <span>🔎 Active Tag Filter: <strong>${escapeHtml(activeTagFilter)}</strong></span>
        <button type="button" class="clear-filter-btn" id="clear-tag-btn">&times; Clear Filter</button>
    `;
    const btn = document.getElementById('clear-tag-btn');
    if (btn) btn.addEventListener('click', () => setTagFilter(''));
}

function updateCategoryTabCounts() {
    const buttons = document.querySelectorAll('.cat-tab');
    buttons.forEach(btn => {
        const cat = btn.dataset.category;
        const count = cat === 'all'
            ? allArticles.length
            : allArticles.filter(a => a.category === cat).length;
        const baseLabel = btn.dataset.baseLabel || btn.textContent.replace(/\s*\(\d+\)$/, '');
        btn.dataset.baseLabel = baseLabel;
        btn.textContent = `${baseLabel} (${count})`;
        btn.classList.toggle('active', cat === activeCategory);
    });
}

function filterAndRender() {
    renderArticles(getFilteredArticles());
}

// ---------------------------------------------------------------------------
// Data Loading & Corpus Switching
// ---------------------------------------------------------------------------
async function loadData() {
    try {
        const response = await fetch('./latest_digest.json');
        if (!response.ok) throw new Error('latest_digest.json not found');

        const data = await response.json();
        digestPayload = data;
        latestArticles = (data.articles || []).map(normalizeArticle);
        archiveArticles = Array.isArray(data.archive_articles) && data.archive_articles.length > 0
            ? data.archive_articles.map(normalizeArticle)
            : latestArticles;

        // Fallback: check ../recent_articles.json when running local dev server from repo root
        if (archiveArticles.length <= latestArticles.length) {
            try {
                const recResp = await fetch('../recent_articles.json');
                if (recResp.ok) {
                    const recJson = await recResp.json();
                    if (Array.isArray(recJson) && recJson.length > archiveArticles.length) {
                        archiveArticles = recJson.map(normalizeArticle);
                    }
                }
            } catch (_) {}
        }

        allArticles = currentScope === 'archive' ? archiveArticles : latestArticles;

        let momentumData = Array.isArray(data.momentum_data) ? data.momentum_data : [];
        try {
            const momResponse = await fetch('./momentum_data.json');
            if (momResponse.ok) {
                const momFromFile = await momResponse.json();
                if (Array.isArray(momFromFile)) momentumData = momFromFile;
            }
        } catch (_) {}
        loadedMomentumData = momentumData;

        let historicalMemory = null;
        try {
            let histResponse = await fetch('./historical_intelligence.json');
            if (!histResponse.ok) histResponse = await fetch('../historical_intelligence.json');
            if (histResponse.ok) historicalMemory = await histResponse.json();
        } catch (_) {}

        let flowMatrix = {};
        try {
            const matrixResponse = await fetch('./source_target_matrix.json');
            if (matrixResponse.ok) {
                const matrixFromFile = await matrixResponse.json();
                if (matrixFromFile && typeof matrixFromFile === 'object' && !Array.isArray(matrixFromFile)) {
                    flowMatrix = matrixFromFile;
                }
            }
        } catch (_) {}

        if (data.date && lastUpdateBadge) {
            lastUpdateBadge.textContent = `Last Update: ${data.date}`;
        }

        try { renderExecutiveBriefing(data.executive_briefing); } catch (e) { console.error('Briefing error:', e); }
        try { renderMomentumPanel(momentumData, historicalMemory); } catch (e) { console.error('Momentum error:', e); }
        try { renderMomentumCharts(momentumData); } catch (e) { console.error('Momentum charts error:', e); }
        try { renderFlowMatrix(flowMatrix, historicalMemory?.matrix_snapshots || []); } catch (e) { console.error('Flow Matrix error:', e); }
        try { renderStandardizationPanel(data.standardization); } catch (e) { console.error('Standardization error:', e); }

        refreshCorpusDependentViews();

    } catch (err) {
        console.error('❌ Critical Error loading 6G data:', err);
        const errorHtml = `
            <div class="loading-state">
                <p style="color: #ff4b4b; font-weight: bold;">Error loading intelligence signals.</p>
                <p style="font-size: 0.8rem; opacity: 0.7;">Check if latest_digest.json is generated and accessible.</p>
            </div>
        `;
        if (articlesGrid) articlesGrid.innerHTML = errorHtml;
        ['standardization-content', 'concepts-content', 'evidence-content', 'momentum-content', 'readiness-cards', 'horizon-roadmap', 'watchlist-content'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = errorHtml;
        });
    }
}

function refreshCorpusDependentViews() {
    allArticles = currentScope === 'archive' ? archiveArticles : latestArticles;

    const readiness = currentScope === 'archive' && Array.isArray(digestPayload.technology_readiness) && digestPayload.technology_readiness.length > 0
        ? digestPayload.technology_readiness
        : computeClientReadiness(allArticles);

    const roadmap = currentScope === 'archive' && digestPayload.horizon_roadmap
        ? digestPayload.horizon_roadmap
        : computeClientRoadmap(allArticles);

    const watchlist = currentScope === 'archive' && digestPayload.wrc27_watchlist
        ? digestPayload.wrc27_watchlist
        : computeClientWatchlist(allArticles);

    renderKpiRibbon(allArticles, readiness, loadedMomentumData, digestPayload.standardization);
    renderReadinessPanel(readiness);
    renderHorizonRoadmap(roadmap);
    renderWatchlistPanel(watchlist);

    populateSourceFilter(allArticles);
    updateCategoryTabCounts();
    checkQuietMonth(allArticles);
    renderConceptsPanel(allArticles);
    renderTopicFrequencyChart(allArticles);
    renderEvidencePanel(allArticles);
    filterAndRender();
}

// ---------------------------------------------------------------------------
// Client-side Analytical Fallbacks (used when toggling scope dynamically)
// ---------------------------------------------------------------------------
function computeClientReadiness(articles) {
    const buckets = {};
    articles.forEach(art => {
        const ai = art.ai_insights;
        if (!ai || ai.is_6g_relevant === false) return;
        const seen = new Set();
        (ai['6g_topics'] || []).forEach(raw => {
            const clean = String(raw).replace(/_/g, ' ').trim();
            if (!clean || clean.toLowerCase() === 'standardization' || clean.toLowerCase() === 'industrial deployment') return;
            if (!seen.has(clean)) {
                seen.add(clean);
                if (!buckets[clean]) buckets[clean] = [];
                buckets[clean].push(art);
            }
        });
    });

    return Object.entries(buckets).map(([tech, items]) => {
        const n = items.length;
        const avg = fn => Math.round((items.reduce((s, a) => s + fn(a), 0) / n) * 100) / 100;
        const avgRes = avg(a => Number(a.ai_insights?.impact_dimensions?.research_intensity || 0));
        const avgDep = avg(a => Number(a.ai_insights?.impact_dimensions?.industrial_deployment || 0));
        const avgStd = avg(a => Number(a.ai_insights?.impact_dimensions?.standardization_influence || 0));
        const avgImp = avg(a => Number(a.ai_insights?.overall_6g_importance || 0));
        let quadrant = 'Standards Incubator';
        if (avgDep >= 3.0 && avgRes >= 2.8) quadrant = 'Commercial Frontrunner';
        else if (avgDep >= 3.0) quadrant = 'Early Commercialization';
        else if (avgRes >= 3.5) quadrant = 'Deep Tech / Lab R&D';
        return {
            technology: tech,
            article_count: n,
            avg_research: avgRes,
            avg_deployment: avgDep,
            avg_standardization: avgStd,
            avg_importance: avgImp,
            quadrant,
            dominant_horizon: items[0]?.time_horizon || 'mid-term',
        };
    }).sort((a, b) => b.article_count - a.article_count || b.avg_importance - a.avg_importance);
}

function computeClientRoadmap(articles) {
    const base = {
        'near-term': { label: 'Near-Term (2026–2027)', phase: '5G-Advanced & 3GPP Rel-20 Bridge', article_count: 0, top_technologies: [], leading_regions: [], milestones: [] },
        'mid-term': { label: 'Mid-Term (2028–2029)', phase: 'WRC-27 Spectrum & Rel-21 6G Freeze', article_count: 0, top_technologies: [], leading_regions: [], milestones: [] },
        'long-term': { label: 'Long-Term (2030+)', phase: 'Commercial IMT-2030 Native Era', article_count: 0, top_technologies: [], leading_regions: [], milestones: [] },
    };
    Object.keys(base).forEach(key => {
        const items = articles.filter(a => a.time_horizon === key && a.ai_insights);
        base[key].article_count = items.length;
        const sorted = [...items].sort((a, b) => (b.ai_insights?.overall_6g_importance || 0) - (a.ai_insights?.overall_6g_importance || 0));
        base[key].milestones = sorted.slice(0, 4).map(a => ({
            article_id: a.article_id,
            title: a.title,
            source: a.source,
            date: a.date,
            importance: a.ai_insights?.overall_6g_importance || 0,
            link: a.link,
        }));
    });
    return base;
}

function computeClientWatchlist(articles) {
    const wgCounts = {};
    const relCounts = {};
    const signals = [];
    articles.forEach(a => {
        const ai = a.ai_insights;
        if (!ai) return;
        const sc = ai.standardization_context || {};
        (sc.working_groups || []).forEach(wg => { wgCounts[wg] = (wgCounts[wg] || 0) + 1; });
        if (sc.target_release) relCounts[sc.target_release] = (relCounts[sc.target_release] || 0) + 1;
        const specScore = Number(ai.impact_dimensions?.spectrum_policy_signal || 0);
        if (specScore >= 3) {
            signals.push({
                article_id: a.article_id,
                title: a.title,
                source: a.source,
                region: ai.source_region || 'Global',
                date: a.date,
                spectrum_score: specScore,
                importance: ai.overall_6g_importance || 0,
                target_release: sc.target_release || '',
                link: a.link,
            });
        }
    });
    signals.sort((a, b) => b.spectrum_score - a.spectrum_score || b.importance - a.importance);
    return {
        working_group_activity: Object.entries(wgCounts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([wg, mentions]) => ({ wg, mentions })),
        target_releases: Object.entries(relCounts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([release, count]) => ({ release, count })),
        spectrum_signals: signals.slice(0, 8),
    };
}

// ---------------------------------------------------------------------------
// KPI Ribbon & Executive Briefing + Export
// ---------------------------------------------------------------------------
function renderKpiRibbon(articles, readiness, momentumData, stdData) {
    const elSignals = document.getElementById('kpi-signals');
    const elFront = document.getElementById('kpi-frontrunner');
    const elLeader = document.getElementById('kpi-leader');
    const elRel21 = document.getElementById('kpi-rel21');

    if (elSignals) elSignals.textContent = `${articles.length} (${currentScope === 'archive' ? '90d' : 'Latest'})`;

    if (elFront) {
        const frontrunner = readiness.find(r => r.quadrant === 'Commercial Frontrunner') || readiness[0];
        elFront.textContent = frontrunner ? frontrunner.technology : 'AI-Native RAN';
    }

    if (elLeader) {
        const latestByReg = {};
        (momentumData || []).forEach(d => {
            if (!latestByReg[d.region] || d.time_window >= latestByReg[d.region].time_window) {
                latestByReg[d.region] = d;
            }
        });
        const topReg = Object.values(latestByReg).sort((a, b) => (b.momentum_score || 0) - (a.momentum_score || 0))[0];
        elLeader.textContent = topReg ? `${getRegionFlag(topReg.region)} ${topReg.region} (${topReg.momentum_score.toFixed(2)})` : '🇪🇺 EU';
    }

    if (elRel21) {
        const pct = stdData?.release_21_progress?.progress_percentage;
        elRel21.textContent = pct != null ? `${pct}%` : 'N/A';
    }
}

function renderExecutiveBriefing(briefing) {
    const container = document.getElementById('briefing-panel');
    const content = document.getElementById('briefing-content');
    if (!container || !content || !briefing) return;

    container.style.display = 'block';
    content.innerHTML = briefing;
}

function exportStakeholderMarkdown() {
    const dateStr = digestPayload.date || new Date().toISOString().slice(0, 10);
    const readiness = digestPayload.technology_readiness || computeClientReadiness(allArticles);
    const watchlist = digestPayload.wrc27_watchlist || computeClientWatchlist(allArticles);
    const filtered = getFilteredArticles();

    const tmpDiv = document.createElement('div');
    tmpDiv.innerHTML = digestPayload.executive_briefing || '';
    const plainBriefing = tmpDiv.textContent.trim();

    const lines = [
        `# 6G Sentinel v2 — Strategic Intelligence Report`,
        `**Report Date:** ${dateStr} | **Active Signals:** ${filtered.length} (of ${allArticles.length} in ${currentScope} corpus)`,
        ``,
        `## 1. Executive Intelligence Briefing`,
        plainBriefing || '_No executive briefing available._',
        ``,
        `## 2. Technology Readiness Matrix (Lab → Commercial)`,
        `| Technology | Signals | Research (0-5) | Deployment (0-5) | Quadrant | Horizon |`,
        `|---|---:|---:|---:|---|---|`,
        ...readiness.slice(0, 10).map(r => `| ${r.technology} | ${r.article_count} | ${r.avg_research} | ${r.avg_deployment} | ${r.quadrant} | ${r.dominant_horizon} |`),
        ``,
        `## 3. WRC-27 Spectrum & 3GPP Release-21 Watchlist`,
        `- **Active Working Groups:** ${(watchlist.working_group_activity || []).map(w => `${w.wg} (${w.mentions})`).join(', ') || 'N/A'}`,
        ...(watchlist.spectrum_signals || []).slice(0, 5).map(s => `- **${s.title}** (${s.source}, ${s.date}) — Spectrum Signal ${s.spectrum_score}/5 · [Source](${s.link})`),
        ``,
        `## 4. Curated Signal Dossiers`,
        ...filtered.slice(0, 20).map(a => {
            const imp = a.ai_insights?.overall_6g_importance ?? a.score ?? '?';
            const sum = a.ai_insights?.summary || a.summary || '';
            return `### [${a.title}](${a.link})\n- **Source:** ${a.source} (${a.category}) | **Region:** ${a.ai_insights?.source_region || 'Global'} | **Horizon:** ${a.time_horizon} | **Impact:** ${imp}/10 | **Date:** ${a.date}\n- ${sum}\n`;
        }),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `6g_intelligence_report_${dateStr}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Pillar 1: Technology Readiness Radar & IMT-2030 Horizon Roadmap
// ---------------------------------------------------------------------------
function renderReadinessPanel(readiness) {
    const cardsContainer = document.getElementById('readiness-cards');
    const canvas = document.getElementById('chart-readiness-matrix');

    if (cardsContainer) {
        if (!readiness || readiness.length === 0) {
            cardsContainer.innerHTML = '<p class="empty-state">No technology readiness data available.</p>';
        } else {
            cardsContainer.innerHTML = readiness.slice(0, 8).map(r => `
                <div class="tech-readiness-card ${activeTagFilter.toLowerCase() === r.technology.toLowerCase() ? 'active-tag' : ''}" data-tech="${escapeHtml(r.technology)}">
                    <div class="tech-card-top">
                        <strong>${escapeHtml(r.technology)}</strong>
                        <span class="quadrant-pill" data-quadrant="${escapeHtml(r.quadrant)}">${escapeHtml(r.quadrant)}</span>
                    </div>
                    <div class="tech-metrics-row">
                        <span>🔬 R&amp;D: <b>${r.avg_research}</b>/5</span>
                        <span>🏗️ Deploy: <b>${r.avg_deployment}</b>/5</span>
                        <span>📡 Signals: <b>${r.article_count}</b></span>
                    </div>
                </div>
            `).join('');

            cardsContainer.querySelectorAll('.tech-readiness-card').forEach(card => {
                card.addEventListener('click', () => setTagFilter(card.dataset.tech || ''));
            });
        }
    }

    destroyChart('readiness');
    if (canvas && window.Chart && readiness && readiness.length > 0) {
        const byQuadrant = {};
        readiness.slice(0, 12).forEach(r => {
            if (!byQuadrant[r.quadrant]) byQuadrant[r.quadrant] = [];
            byQuadrant[r.quadrant].push({
                x: r.avg_research,
                y: r.avg_deployment,
                r: Math.max(7, Math.min(24, 5 + r.article_count * 1.3)),
                tech: r.technology,
                count: r.article_count,
                imp: r.avg_importance,
            });
        });

        const datasets = Object.entries(byQuadrant).map(([quadrant, pts]) => ({
            label: quadrant,
            data: pts,
            backgroundColor: (QUADRANT_COLORS[quadrant] || 'rgba(0, 242, 255, 0.7)').replace('0.85)', '0.55)'),
            borderColor: QUADRANT_COLORS[quadrant] || '#00f2ff',
            borderWidth: 2,
        }));

        chartInstances['readiness'] = new Chart(canvas.getContext('2d'), {
            type: 'bubble',
            data: { datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'bottom' },
                    tooltip: {
                        callbacks: {
                            label: ctx => {
                                const raw = ctx.raw;
                                return `${raw.tech}: R&D ${raw.x}/5, Deploy ${raw.y}/5 (${raw.count} signals, Impact ${raw.imp}/10)`;
                            }
                        }
                    }
                },
                scales: {
                    x: { title: { display: true, text: 'Academic & Lab Research Intensity (0–5)' }, min: 0, max: 5.3 },
                    y: { title: { display: true, text: 'Commercial & Field-Trial Deployment (0–5)' }, min: 0, max: 5.3 },
                }
            }
        });
    }
}

function renderHorizonRoadmap(roadmap) {
    const container = document.getElementById('horizon-roadmap');
    if (!container) return;
    const keys = ['near-term', 'mid-term', 'long-term'];
    container.innerHTML = keys.map(k => {
        const col = roadmap?.[k] || { label: k, phase: '', article_count: 0, top_technologies: [], milestones: [] };
        const techTags = (col.top_technologies || []).map(t => `<span class="mini-pill">${escapeHtml(t)}</span>`).join('');
        const msHtml = (col.milestones || []).map(m => `
            <div class="milestone-item" data-article-id="${escapeHtml(m.article_id)}">
                <div class="milestone-meta">
                    <span>${escapeHtml(m.source)}</span>
                    <span class="milestone-imp">Impact ${escapeHtml(String(m.importance))}/10</span>
                </div>
                <div class="milestone-title">${escapeHtml(m.title)}</div>
            </div>
        `).join('') || '<p class="empty-inline">No signals in this horizon yet.</p>';

        return `
            <div class="horizon-column" data-horizon="${escapeHtml(k)}">
                <div class="horizon-header">
                    <span class="horizon-count">${col.article_count} signals</span>
                    <h4>${escapeHtml(col.label)}</h4>
                    <p class="horizon-phase">${escapeHtml(col.phase)}</p>
                </div>
                <div class="horizon-techs">${techTags}</div>
                <div class="horizon-milestones">${msHtml}</div>
            </div>
        `;
    }).join('');

    container.querySelectorAll('.milestone-item').forEach(el => {
        el.addEventListener('click', () => openArticleModalById(el.dataset.articleId));
    });
}

// ---------------------------------------------------------------------------
// Pillar 3: WRC-27 Spectrum & 3GPP Release-21 Watchlist
// ---------------------------------------------------------------------------
function renderWatchlistPanel(watchlist) {
    const container = document.getElementById('watchlist-content');
    if (!container) return;

    const wgs = watchlist?.working_group_activity || [];
    const rels = watchlist?.target_releases || [];
    const signals = watchlist?.spectrum_signals || [];

    const wgHtml = wgs.length
        ? wgs.map(w => `<span class="wg-pill"><strong>${escapeHtml(w.wg)}</strong> · ${w.mentions} refs</span>`).join('')
        : '<span class="empty-inline">No WG references extracted.</span>';

    const relHtml = rels.length
        ? rels.map(r => `<span class="rel-pill">${escapeHtml(r.release)}: <b>${r.count}</b></span>`).join('')
        : '';

    const sigHtml = signals.length
        ? signals.map(s => `
            <div class="spectrum-alert-card" data-article-id="${escapeHtml(s.article_id)}">
                <div class="spectrum-alert-top">
                    <span class="source-tag">${getRegionFlag(s.region)} ${escapeHtml(s.source)}</span>
                    <span class="spectrum-badge">Spectrum Signal ${escapeHtml(String(s.spectrum_score))}/5</span>
                </div>
                <h4>${escapeHtml(s.title)}</h4>
                <div class="spectrum-alert-meta">
                    <span>📅 ${escapeHtml(s.date)}</span>
                    ${s.target_release ? `<span>🎯 ${escapeHtml(s.target_release)}</span>` : ''}
                    <span>⚡ Impact ${escapeHtml(String(s.importance))}/10</span>
                </div>
            </div>
        `).join('')
        : '<p class="empty-state">No high-priority spectrum policy alerts in current window.</p>';

    container.innerHTML = `
        <div class="watchlist-meta-strip">
            <div class="watchlist-group">
                <span class="strip-label">Active 3GPP Working Groups:</span>
                <div class="pill-wrap">${wgHtml}</div>
            </div>
            ${relHtml ? `<div class="watchlist-group"><span class="strip-label">Target Releases:</span><div class="pill-wrap">${relHtml}</div></div>` : ''}
        </div>
        <div class="spectrum-alerts-grid">${sigHtml}</div>
    `;

    container.querySelectorAll('.spectrum-alert-card').forEach(el => {
        el.addEventListener('click', () => openArticleModalById(el.dataset.articleId));
    });
}

// ---------------------------------------------------------------------------
// Pillar 2: Intelligence Signal Explorer & Dossier Modal
// ---------------------------------------------------------------------------
function renderArticles(articles) {
    if (!articlesGrid) return;
    if (articles.length === 0) {
        articlesGrid.innerHTML = '<div class="loading-state"><p>No signals match your active filters.</p></div>';
        return;
    }

    articlesGrid.innerHTML = articles.map(article => {
        const ai = article.ai_insights;
        const impact = ai?.impact_score ?? ai?.overall_6g_importance ?? article.score ?? '?';
        const impactLabel = ai ? 'Impact' : 'Relevance';
        const regionFlag = ai ? getRegionFlag(ai.source_region) : '🌍';
        const summary = ai?.summary || article.summary || '';
        const horizonLabel = article.time_horizon || 'mid-term';
        const topTopics = (ai?.['6g_topics'] || []).slice(0, 3);

        return `
            <article class="article-card" data-article-id="${escapeHtml(article.article_id)}">
                <div class="card-meta-top">
                    <div class="source-tag">${regionFlag} ${escapeHtml(article.source)}</div>
                    <span class="cat-badge">${escapeHtml(article.category)}</span>
                </div>
                <h3>${escapeHtml(article.title)}</h3>
                <p class="article-summary">${escapeHtml(summary)}</p>
                <div class="card-topic-strip">
                    <span class="horizon-chip horizon-${escapeHtml(horizonLabel)}">${escapeHtml(horizonLabel)}</span>
                    ${topTopics.map(t => `<span class="card-mini-topic">${escapeHtml(t)}</span>`).join('')}
                </div>
                <div class="article-footer">
                    <div class="impact-badge">${impactLabel}: ${escapeHtml(String(impact))}/10</div>
                    <div class="date-text">${escapeHtml(article.date)} · <span class="inspect-hint">Inspect Dossier →</span></div>
                </div>
            </article>
        `;
    }).join('');

    articlesGrid.querySelectorAll('.article-card').forEach(card => {
        card.addEventListener('click', () => openArticleModalById(card.dataset.articleId));
    });
}

function openArticleModalById(articleId) {
    const article = archiveArticles.find(a => a.article_id === articleId)
        || latestArticles.find(a => a.article_id === articleId);
    if (!article || !modal || !modalBody) return;

    const ai = article.ai_insights || {};
    const dims = ai.impact_dimensions || {};
    const wp = ai.world_power_impact || {};
    const sc = ai.standardization_context || {};
    const safeLink = safeUrl(article.link);
    const regionFlag = getRegionFlag(ai.source_region);
    const imp = ai.overall_6g_importance ?? article.score ?? '?';

    const dimLabels = [
        ['research_intensity', '🔬 Research Intensity'],
        ['standardization_influence', '📐 Standardization Influence'],
        ['industrial_deployment', '🏗️ Industrial Deployment'],
        ['spectrum_policy_signal', '📡 Spectrum & Policy Signal'],
        ['ecosystem_maturity', '🌐 Ecosystem Maturity'],
    ];

    const dimBarsHtml = dimLabels.map(([key, label]) => {
        const val = Number(dims[key] || 0);
        const pct = Math.min(100, Math.round((val / 5) * 100));
        return `
            <div class="dossier-bar-row">
                <span class="dossier-bar-label">${label}</span>
                <div class="dossier-bar-track"><div class="dossier-bar-fill" style="width:${pct}%"></div></div>
                <span class="dossier-bar-val">${val}/5</span>
            </div>
        `;
    }).join('');

    const wpHtml = REGIONS.map(r => {
        const val = Number(wp[r] || 0);
        const pct = Math.min(100, Math.round((val / 5) * 100));
        return `
            <div class="dossier-bar-row">
                <span class="dossier-bar-label">${getRegionFlag(r)} ${r}</span>
                <div class="dossier-bar-track"><div class="dossier-bar-fill geo" style="width:${pct}%"></div></div>
                <span class="dossier-bar-val">${val}/5</span>
            </div>
        `;
    }).join('');

    const evidenceHtml = (ai.key_evidence || []).length
        ? `<ul class="dossier-evidence-list">${ai.key_evidence.map(ev => `<li>${escapeHtml(ev)}</li>`).join('')}</ul>`
        : '<p class="empty-inline">No discrete technical evidence extracted.</p>';

    const conceptsHtml = [
        ...(ai['6g_topics'] || []),
        ...(ai.emerging_concepts || []),
    ].map(c => `<span class="concept-tag modal-chip" data-chip="${escapeHtml(c)}">${escapeHtml(c)}</span>`).join('');

    const stdMetaParts = [];
    if (sc.target_release) stdMetaParts.push(`<span>🎯 Release: <b>${escapeHtml(sc.target_release)}</b></span>`);
    if ((sc.working_groups || []).length) stdMetaParts.push(`<span>👥 WGs: <b>${escapeHtml(sc.working_groups.join(', '))}</b></span>`);
    if ((sc.work_items || []).length) stdMetaParts.push(`<span>📋 Work Items: <b>${escapeHtml(sc.work_items.join(', '))}</b></span>`);
    if ((sc.tdoc_refs || []).length) stdMetaParts.push(`<span>📄 TDocs: <b>${escapeHtml(sc.tdoc_refs.join(', '))}</b></span>`);

    modalBody.innerHTML = `
        <div class="dossier-header">
            <div class="dossier-badges">
                <span class="source-tag">${regionFlag} ${escapeHtml(article.source)}</span>
                <span class="cat-badge">${escapeHtml(article.category)}</span>
                <span class="horizon-chip horizon-${escapeHtml(article.time_horizon)}">${escapeHtml(article.time_horizon)}</span>
                <span class="impact-badge">Overall 6G Impact: ${escapeHtml(String(imp))}/10</span>
            </div>
            <h2 id="modal-title">${escapeHtml(article.title)}</h2>
            <div class="dossier-date">Published: ${escapeHtml(article.date)}</div>
        </div>

        <div class="dossier-summary-box">
            <h4>Executive AI Synthesis</h4>
            <p>${escapeHtml(ai.summary || article.summary || '')}</p>
        </div>

        ${stdMetaParts.length ? `<div class="dossier-std-strip">${stdMetaParts.join('')}</div>` : ''}

        <div class="dossier-two-col">
            <div class="dossier-panel">
                <h4>5-Axis Strategic Dimensions</h4>
                ${dimBarsHtml}
            </div>
            <div class="dossier-panel">
                <h4>Geopolitical Footprint</h4>
                ${wpHtml}
            </div>
        </div>

        <div class="dossier-panel" style="margin-top:1rem;">
            <h4>Key Technical Evidence</h4>
            ${evidenceHtml}
        </div>

        ${conceptsHtml ? `<div class="dossier-panel" style="margin-top:1rem;"><h4>Topics &amp; Emerging Concepts (Click to Filter)</h4><div class="concepts-content" style="margin-top:0.6rem;">${conceptsHtml}</div></div>` : ''}

        <div class="dossier-actions">
            <a href="${escapeHtml(safeLink)}" target="_blank" rel="noopener noreferrer" class="action-btn primary-link">
                Read Original Source ↗
            </a>
        </div>
    `;

    modalBody.querySelectorAll('.modal-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            closeModal();
            setTagFilter(chip.dataset.chip || '');
        });
    });

    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
}

function closeModal() {
    if (!modal) return;
    modal.classList.remove('open');
    document.body.style.overflow = '';
}

// ---------------------------------------------------------------------------
// Existing Panels (Upgraded for Interactivity & Chart Re-rendering)
// ---------------------------------------------------------------------------
function renderMomentumPanel(momentumData, historicalMemory) {
    const container = document.getElementById('momentum-content');
    if (!container) return;
    if (!momentumData || momentumData.length === 0) {
        container.innerHTML = `<p>No current momentum data available.</p>`;
        return;
    }
    container.innerHTML = '';
    renderMomentumCards(momentumData, container);
}

function renderMomentumCards(momentumData, container) {
    const sorted = [...momentumData].sort((a, b) => {
        if (a.region !== b.region) return a.region.localeCompare(b.region);
        return a.time_window.localeCompare(b.time_window);
    });

    container.innerHTML = sorted.map(entry => {
        const flag = getRegionFlag(entry.region);
        const scoreVal = typeof entry.momentum_score === 'number' ? entry.momentum_score.toFixed(1) : escapeHtml(String(entry.momentum_score));
        return `
            <div class="momentum-card">
                <div class="momentum-header">
                    <span class="region-flag">${flag}</span>
                    <span class="region-name">${escapeHtml(entry.region)}</span>
                </div>
                <div class="momentum-score">Score: <strong>${scoreVal}</strong></div>
                <div class="momentum-quarter">${escapeHtml(entry.time_window)}</div>
                <div class="momentum-breakdown">
                    <div>Res: ${escapeHtml(String(entry.research_intensity))}</div>
                    <div>Std: ${escapeHtml(String(entry.standardization_influence))}</div>
                    <div>Dep: ${escapeHtml(String(entry.industrial_deployment))}</div>
                    <div>Spec: ${escapeHtml(String(entry.spectrum_policy_signal))}</div>
                </div>
            </div>
        `;
    }).join('');
}

function renderTopicFrequencyChart(articles) {
    const canvas = document.getElementById('topics-chart-canvas');
    const topicsChart = document.getElementById('topics-chart');

    if (topicsChart) {
        const loader = topicsChart.querySelector('.loading-state');
        if (loader) loader.remove();
    }

    destroyChart('topics');
    if (!canvas || !window.Chart) return;

    const topicCounts = {};
    articles.forEach(article => {
        (article.ai_insights?.['6g_topics'] || []).forEach(topic => {
            const clean = String(topic).replace(/_/g, ' ');
            topicCounts[clean] = (topicCounts[clean] || 0) + 1;
        });
    });

    const topics = Object.entries(topicCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10);

    if (topics.length === 0) return;

    chartInstances['topics'] = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: topics.map(t => t[0]),
            datasets: [{
                label: 'Signal Frequency',
                data: topics.map(t => t[1]),
                backgroundColor: 'rgba(112, 0, 255, 0.6)',
                borderColor: '#00f2ff',
                borderWidth: 1,
                borderRadius: 6
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { display: false } },
                y: { grid: { display: false } }
            }
        }
    });
}

function renderStandardizationPanel(stdData) {
    const container = document.getElementById('standardization-content');
    if (!container) return;
    if (!stdData || !stdData.release_21_progress) {
        container.innerHTML = `<p>No standardization data available.</p>`;
        return;
    }

    const progress = stdData.release_21_progress;
    const meetings = stdData.recent_meetings || [];
    const wgGroups = stdData.work_items_by_group || progress.work_items_by_group || {};
    const dataSource = progress.data_source || "live";
    const pct = Number(progress.progress_percentage) || 0;

    let html = `<h3>3GPP Release 21 Overall Completion</h3>`;
    if (dataSource === "sample") {
        html += `<div class="sample-data-badge">⚠️ Work-plan .xlsx rate-limited on 3GPP FTP — showing baseline Rel-21 work-item counts + live 3GPP WG meeting telemetry</div>`;
    }

    html += `
        <div class="progress-bar-container">
            <div class="progress-bar">
                <div class="progress-fill" style="width: ${pct}%">${pct}%</div>
            </div>
            <p class="progress-stats">${escapeHtml(String(progress.completed))}/${escapeHtml(String(progress.total_work_items))} Work Items Completed (${escapeHtml(String(progress.in_progress || 0))} In Progress)</p>
        </div>
    `;

    const wgEntries = Object.entries(wgGroups);
    if (wgEntries.length > 0) {
        html += `<div class="wg-breakdown"><h4>Working Group Breakdown</h4><div class="wg-cards">`;
        wgEntries.forEach(([wgName, stats]) => {
            html += `
                <div class="wg-card">
                    <div class="wg-name">${escapeHtml(wgName)}</div>
                    <div class="wg-progress">${escapeHtml(String(stats.progress ?? 0))}%</div>
                    <div class="wg-stats">${escapeHtml(String(stats.completed ?? 0))}/${escapeHtml(String(stats.total ?? 0))} done</div>
                </div>
            `;
        });
        html += `</div></div>`;
    }

    if (meetings.length > 0) {
        html += `<h4>Recent &amp; Upcoming Live 3GPP Meetings</h4><div class="meetings-list">`;
        meetings.forEach(m => {
            html += `
                <div class="meeting-card">
                    <div class="meeting-header">
                        <span class="meeting-wg">${escapeHtml(m.working_group)}</span>
                        <span class="meeting-id">${escapeHtml(m.meeting_id)}</span>
                        ${m.location ? `<span class="meeting-meta" style="margin:0 0 0 auto;">📍 ${escapeHtml(m.location)}</span>` : ''}
                    </div>
                </div>
            `;
        });
        html += `</div>`;
    }

    container.innerHTML = html;
}

function renderConceptsPanel(articles) {
    const container = document.getElementById('concepts-content');
    if (!container) return;
    const counts = {};
    articles.forEach(article => {
        (article.ai_insights?.emerging_concepts || []).forEach(c => {
            counts[c] = (counts[c] || 0) + 1;
        });
    });

    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 36);
    if (sorted.length === 0) {
        container.innerHTML = '<p class="empty-state">No emerging concepts extracted this cycle.</p>';
        return;
    }

    container.innerHTML = sorted.map(([c, count]) => {
        const isActive = activeTagFilter.toLowerCase() === c.toLowerCase();
        return `<button type="button" class="concept-tag ${isActive ? 'active' : ''}" data-concept="${escapeHtml(c)}">${escapeHtml(c)} ${count > 1 ? `<small>(${count})</small>` : ''}</button>`;
    }).join('');

    container.querySelectorAll('.concept-tag').forEach(btn => {
        btn.addEventListener('click', () => setTagFilter(btn.dataset.concept || ''));
    });
}

function renderEvidencePanel(articles) {
    const container = document.getElementById('evidence-content');
    if (!container) return;
    const rows = [];
    articles.forEach(article => {
        (article.ai_insights?.key_evidence || []).slice(0, 2).forEach(ev => {
            rows.push({
                text: ev,
                source: article.source,
                date: article.date,
                articleId: article.article_id,
                region: article.ai_insights?.source_region,
            });
        });
    });

    if (rows.length === 0) {
        container.innerHTML = '<p class="empty-state">No key evidence extracted this cycle.</p>';
        return;
    }

    container.innerHTML = rows.slice(0, 24).map(r => `
        <div class="evidence-card clickable" data-article-id="${escapeHtml(r.articleId)}">
            <span class="evidence-source-pill">${getRegionFlag(r.region)} ${escapeHtml(r.source)}</span>
            <span class="evidence-text">${escapeHtml(r.text)}</span>
            <span class="evidence-date">${escapeHtml(r.date)}</span>
        </div>
    `).join('');

    container.querySelectorAll('.evidence-card').forEach(el => {
        el.addEventListener('click', () => openArticleModalById(el.dataset.articleId));
    });
}

function renderFlowMatrix(matrix, matrixSnapshots) {
    const container = document.getElementById('flow-matrix');
    if (!container) return;
    const snapshots = Array.isArray(matrixSnapshots) ? matrixSnapshots : [];

    const hasData = REGIONS.some(r => r in matrix);
    if (!hasData && snapshots.length === 0) {
        container.innerHTML = '<p class="empty-state">No influence data available for this cycle.</p>';
        return;
    }

    function buildTableHtml(m) {
        if (!REGIONS.some(r => r in m)) {
            return '<p class="empty-state">No influence data for this snapshot.</p>';
        }
        let html = `<table class="flow-table"><thead><tr><th>Source → Target</th>${REGIONS.map(r => `<th>${getRegionFlag(r)} ${escapeHtml(r)}</th>`).join('')}</tr></thead><tbody>`;
        REGIONS.forEach(source => {
            html += `<tr><td class="row-label">${getRegionFlag(source)} ${escapeHtml(source)}</td>`;
            REGIONS.forEach(target => {
                const val = m[source]?.[target] ?? 0;
                const intensity = Math.min(0.45, (Number(val) || 0) / 3000);
                html += `<td class="flow-cell" style="background: rgba(0, 242, 255, ${intensity.toFixed(2)});">${typeof val === 'number' ? Math.round(val) : escapeHtml(String(val))}</td>`;
            });
            html += `</tr>`;
        });
        html += `</tbody></table>`;
        return html;
    }

    let selectorHtml = '';
    if (snapshots.length > 0) {
        const options = snapshots
            .map(s => `<option value="${escapeHtml(s.date)}">${escapeHtml(s.date)}</option>`)
            .join('');
        selectorHtml = `
            <div class="matrix-controls" style="margin-bottom:0.75rem;">
                <label for="matrix-date-select" style="margin-right:0.5rem;">Historical snapshot:</label>
                <select id="matrix-date-select">
                    <option value="__current__">Current (cumulative)</option>
                    ${options}
                </select>
            </div>
        `;
    }

    const trendCanvasHtml = snapshots.length > 1
        ? `<div class="chart-container" style="margin-top:1.5rem;"><h3>📊 Regional Outbound Influence Over Time</h3><canvas id="matrix-trend-chart"></canvas></div>`
        : '';

    container.innerHTML = selectorHtml
        + `<div id="flow-table-content">${buildTableHtml(matrix)}</div>`
        + trendCanvasHtml;

    if (snapshots.length > 0) {
        const select = document.getElementById('matrix-date-select');
        if (select) {
            select.addEventListener('change', () => {
                const tableContent = document.getElementById('flow-table-content');
                if (!tableContent) return;
                if (select.value === '__current__') {
                    tableContent.innerHTML = buildTableHtml(matrix);
                } else {
                    const snap = snapshots.find(s => s.date === select.value);
                    tableContent.innerHTML = snap ? buildTableHtml(snap.matrix) : buildTableHtml(matrix);
                }
            });
        }

        const trendCanvas = document.getElementById('matrix-trend-chart');
        if (trendCanvas) renderMatrixTrendChart(trendCanvas, snapshots);
    }
}

function renderMatrixTrendChart(canvas, snapshots) {
    if (!window.Chart || !snapshots || snapshots.length < 2) return;
    destroyChart('matrixTrend');
    const labels = snapshots.map(s => s.date);
    const datasets = REGIONS.map(region => ({
        label: `${getRegionFlag(region)} ${region}`,
        data: snapshots.map(s => {
            const row = s.matrix?.[region];
            if (!row) return 0;
            return Object.values(row).reduce((sum, v) => sum + (typeof v === 'number' ? v : 0), 0);
        }),
        borderColor: REGION_COLORS[region],
        backgroundColor: REGION_COLORS[region].replace('0.8)', '0.15)'),
        tension: 0.4,
        fill: false,
        spanGaps: true,
    }));

    chartInstances['matrixTrend'] = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: { labels, datasets },
        options: {
            responsive: true,
            plugins: {
                title: { display: true, text: 'Total Outbound Influence by Region Over Time' },
                legend: { position: 'bottom' },
            },
            scales: {
                y: { title: { display: true, text: 'Total Influence Score' }, min: 0 },
                x: { title: { display: true, text: 'Date' } },
            },
        },
    });
}

function populateSourceFilter(articles) {
    if (!sourceFilter) return;
    const prev = sourceFilter.value;
    sourceFilter.innerHTML = '<option value="all">All Sources</option>';
    const sources = [...new Set(articles.map(a => a.source))].sort();
    sources.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s;
        opt.textContent = s;
        sourceFilter.appendChild(opt);
    });
    if ([...sourceFilter.options].some(o => o.value === prev)) {
        sourceFilter.value = prev;
    }
}

function checkQuietMonth(articles) {
    const banner = document.getElementById('quiet-banner');
    if (banner) banner.style.display = articles.length === 0 ? 'block' : 'none';
}

function renderMomentumCharts(momentumData) {
    if (!momentumData || momentumData.length === 0 || typeof Chart === 'undefined') return;
    _renderHeatmap(momentumData);
    _renderRadarCharts(momentumData);
    _renderLineChart(momentumData);
}

function _renderHeatmap(momentumData) {
    const canvas = document.getElementById('chart-heatmap');
    if (!canvas) return;
    destroyChart('heatmap');

    const quarters = [...new Set(momentumData.map(d => d.time_window))].sort();
    const matrix = {};
    REGIONS.forEach(r => { matrix[r] = {}; });
    momentumData.forEach(d => { if (matrix[d.region]) matrix[d.region][d.time_window] = d.momentum_score; });

    const datasets = REGIONS.map(region => ({
        label: region,
        data: quarters.map(q => matrix[region][q] ?? null),
        borderColor: REGION_COLORS[region],
        backgroundColor: REGION_COLORS[region],
        fill: false,
        tension: 0.3,
        pointRadius: 6,
    }));

    chartInstances['heatmap'] = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: { labels: quarters, datasets },
        options: {
            responsive: true,
            plugins: {
                title: { display: true, text: '6G Momentum Heatmap (Regions × Quarters)' },
                legend: { position: 'bottom' },
            },
            scales: {
                y: { title: { display: true, text: 'Momentum Score' }, min: 0, max: 5 },
                x: { title: { display: true, text: 'Quarter' } },
            },
        },
    });
}

const RADAR_DIMS = ['research_intensity', 'standardization_influence', 'industrial_deployment', 'spectrum_policy_signal', 'ecosystem_maturity'];
const RADAR_LABELS = ['Research', 'Standardization', 'Deployment', 'Spectrum', 'Ecosystem'];

function _renderRadarCharts(momentumData) {
    const container = document.getElementById('chart-radar-container');
    if (!container) return;

    const latestByRegion = {};
    momentumData.forEach(d => {
        if (!latestByRegion[d.region] || d.time_window > latestByRegion[d.region].time_window) {
            latestByRegion[d.region] = d;
        }
    });

    container.innerHTML = '';
    REGIONS.forEach(region => {
        const entry = latestByRegion[region];
        if (!entry) return;
        destroyChart(`radar_${region}`);

        const wrapper = document.createElement('div');
        wrapper.className = 'radar-wrapper';
        const canvas = document.createElement('canvas');
        canvas.id = `radar-${region}`;
        wrapper.appendChild(canvas);
        container.appendChild(wrapper);

        chartInstances[`radar_${region}`] = new Chart(canvas.getContext('2d'), {
            type: 'radar',
            data: {
                labels: RADAR_LABELS,
                datasets: [{
                    label: `${getRegionFlag(region)} ${region} (${entry.time_window})`,
                    data: RADAR_DIMS.map(d => entry[d] ?? 0),
                    backgroundColor: REGION_COLORS[region].replace('0.8)', '0.25)'),
                    borderColor: REGION_COLORS[region],
                    pointBackgroundColor: REGION_COLORS[region],
                }],
            },
            options: {
                responsive: true,
                plugins: { legend: { position: 'top' } },
                scales: { r: { min: 0, max: 5, ticks: { stepSize: 1 } } },
            },
        });
    });
}

function _renderLineChart(momentumData) {
    const canvas = document.getElementById('chart-momentum-line');
    if (!canvas) return;
    destroyChart('momentumLine');

    const quarters = [...new Set(momentumData.map(d => d.time_window))].sort();
    const matrix = {};
    REGIONS.forEach(r => { matrix[r] = {}; });
    momentumData.forEach(d => { if (matrix[d.region]) matrix[d.region][d.time_window] = d.momentum_score; });

    const datasets = REGIONS.map(region => ({
        label: `${getRegionFlag(region)} ${region}`,
        data: quarters.map(q => matrix[region][q] ?? null),
        borderColor: REGION_COLORS[region],
        backgroundColor: REGION_COLORS[region].replace('0.8)', '0.15)'),
        fill: true,
        tension: 0.4,
        spanGaps: true,
    }));

    chartInstances['momentumLine'] = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: { labels: quarters, datasets },
        options: {
            responsive: true,
            plugins: {
                title: { display: true, text: '6G Momentum Evolution by Region' },
                legend: { position: 'bottom' },
            },
            scales: {
                y: { title: { display: true, text: 'Momentum Score' }, min: 0 },
                x: { title: { display: true, text: 'Quarter' } },
            },
        },
    });
}

// ---------------------------------------------------------------------------
// Event Listeners & Initialization
// ---------------------------------------------------------------------------
if (searchInput) searchInput.addEventListener('input', filterAndRender);
if (sourceFilter) sourceFilter.addEventListener('change', filterAndRender);
if (regionFilter) regionFilter.addEventListener('change', filterAndRender);
if (horizonFilter) horizonFilter.addEventListener('change', filterAndRender);

document.querySelectorAll('.cat-tab').forEach(btn => {
    btn.addEventListener('click', () => {
        activeCategory = btn.dataset.category || 'all';
        updateCategoryTabCounts();
        filterAndRender();
    });
});

const scopeArchiveBtn = document.getElementById('scope-archive');
const scopeLatestBtn = document.getElementById('scope-latest');
if (scopeArchiveBtn && scopeLatestBtn) {
    scopeArchiveBtn.addEventListener('click', () => {
        currentScope = 'archive';
        scopeArchiveBtn.classList.add('active');
        scopeLatestBtn.classList.remove('active');
        refreshCorpusDependentViews();
    });
    scopeLatestBtn.addEventListener('click', () => {
        currentScope = 'latest';
        scopeLatestBtn.classList.add('active');
        scopeArchiveBtn.classList.remove('active');
        refreshCorpusDependentViews();
    });
}

const exportBtn = document.getElementById('export-report-btn');
if (exportBtn) exportBtn.addEventListener('click', exportStakeholderMarkdown);

if (modalClose) modalClose.addEventListener('click', closeModal);
if (modal) {
    modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
}
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
});

loadData();

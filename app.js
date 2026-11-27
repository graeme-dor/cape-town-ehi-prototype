/* Cape Town Geospatial Reasoning Agent — Clean Live-Demo Prototype
 * Starts on a clean satellite map + calm empty chat.
 * For each natural-language question, the agent visibly runs a clear 3-step arc:
 *   1. Process question
 *   2. Identify & add relevant datasets to the map in real time (one by one)
 *   3. Interrogate datasets & generate concise, drill-down insights
 */

if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
  import("https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js").catch(() => {});
}

const LAYER_GROUPS = {
  "aois": ["aois-circle"],
  "refuse-beats": ["beats-fill", "beats-outline"],
  "buildings": ["buildings-fill", "buildings-outline"],
  "watercourses": ["watercourses-line"],
  "water-quality": ["wqm-circle"],
  "health-facilities": ["facilities-circle"],
  "health-regions": ["regions-outline"],
  "wards-drought": ["wards-fill", "wards-outline"],
  "sewer-spills": ["spills-heat", "spills-circle"],
  "priorities": []
};

const datasets = {
  regions: null,
  wards: null,
  aois: null,
  beats: null,
  buildings: null,
  watercourses: null,
  wqm: null,
  facilities: null,
  spills: null,
  priorities: null
};

const state = {
  busy: false,
  activePathway: "waste", // "waste" or "combined" — switches active priority markers & halos dynamically
  approvedIds: new Set(),
  priorityMarkers: new Map(), // keyed by site id (e.g. "waste-1", "comb-1")
  activeLayers: new Set()
};

// MapLibre GL JS: Esri World Imagery + Esri World Boundaries & Places (no API key required)
const map = new maplibregl.Map({
  container: "map",
  center: [18.565, -33.995],
  zoom: 10.35,
  pitch: 22,
  bearing: -8,
  maxZoom: 18,
  style: {
    version: 8,
    sources: {
      "esri-satellite": {
        type: "raster",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
        ],
        tileSize: 256,
        attribution: "Imagery: Esri &middot; Municipal GIS: City of Cape Town Open Data"
      },
      "esri-reference": {
        type: "raster",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
        ],
        tileSize: 256
      }
    },
    layers: [
      { id: "satellite-base", type: "raster", source: "esri-satellite" },
      { id: "place-labels", type: "raster", source: "esri-reference", paint: { "raster-opacity": 0.92 } }
    ]
  }
});

map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");

async function loadAllData() {
  const fetchJson = (url) => fetch(url, { cache: "no-store" }).then(r => r.json());
  const [
    regions, wards, aois, beats, buildings,
    watercourses, wqm, facilities, spills, priorities
  ] = await Promise.all([
    fetchJson("data/city_health_regions.geojson?v=3"),
    fetchJson("data/wards_enriched.geojson?v=3"),
    fetchJson("data/areas_of_informality_pts.geojson?v=3"),
    fetchJson("data/refuse_beats_slim.geojson?v=3"),
    fetchJson("data/building_footprints_sample.geojson?v=3"),
    fetchJson("data/watercourses_slim.geojson?v=3"),
    fetchJson("data/water_quality_sites.geojson?v=3"),
    fetchJson("data/health_facilities_clean.geojson?v=3"),
    fetchJson("data/sewer_spills_sim.geojson?v=3"),
    fetchJson("data/pilot_priorities.geojson?v=3")
  ]);

  Object.assign(datasets, {
    regions, wards, aois, beats, buildings,
    watercourses, wqm, facilities, spills, priorities
  });

  map.addSource("regions", { type: "geojson", data: regions });
  map.addSource("wards", { type: "geojson", data: wards });
  map.addSource("aois", { type: "geojson", data: aois });
  map.addSource("beats", { type: "geojson", data: beats });
  map.addSource("buildings", { type: "geojson", data: buildings });
  map.addSource("watercourses", { type: "geojson", data: watercourses });
  map.addSource("wqm", { type: "geojson", data: wqm });
  map.addSource("facilities", { type: "geojson", data: facilities });
  map.addSource("spills", { type: "geojson", data: spills });
  map.addSource("priorities-src", { type: "geojson", data: priorities });

  // All data layers start hidden so the viewer watches the agent add them live!
  map.addLayer({
    id: "wards-fill",
    type: "fill",
    source: "wards",
    layout: { visibility: "none" },
    paint: {
      "fill-color": [
        "interpolate", ["linear"], ["get", "drought_change_sim"],
        25, "#4f9d69",
        50, "#e9c46a",
        72, "#d95d39",
        88, "#8c1d28"
      ],
      "fill-opacity": 0.3
    }
  }, "place-labels");

  map.addLayer({
    id: "wards-outline",
    type: "line",
    source: "wards",
    layout: { visibility: "none" },
    paint: { "line-color": "rgba(255,255,255,0.42)", "line-width": 0.75 }
  }, "place-labels");

  map.addLayer({
    id: "regions-outline",
    type: "line",
    source: "regions",
    layout: { visibility: "none" },
    paint: { "line-color": "#ffffff", "line-width": 1.6, "line-dasharray": [3, 2], "line-opacity": 0.8 }
  }, "place-labels");

  map.addLayer({
    id: "beats-fill",
    type: "fill",
    source: "beats",
    layout: { visibility: "none" },
    paint: { "fill-color": "#2ba37d", "fill-opacity": 0.24 }
  }, "place-labels");

  map.addLayer({
    id: "beats-outline",
    type: "line",
    source: "beats",
    layout: { visibility: "none" },
    paint: { "line-color": "#5ef0bd", "line-width": 1.3, "line-opacity": 0.88 }
  }, "place-labels");

  map.addLayer({
    id: "buildings-fill",
    type: "fill",
    source: "buildings",
    minzoom: 12.2,
    layout: { visibility: "none" },
    paint: { "fill-color": "#ffd166", "fill-opacity": 0.72 }
  }, "place-labels");

  map.addLayer({
    id: "buildings-outline",
    type: "line",
    source: "buildings",
    minzoom: 12.2,
    layout: { visibility: "none" },
    paint: { "line-color": "#731d2b", "line-width": 0.6 }
  }, "place-labels");

  map.addLayer({
    id: "watercourses-line",
    type: "line",
    source: "watercourses",
    layout: { visibility: "none" },
    paint: {
      "line-color": "#33c9ff",
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 3.2],
      "line-opacity": 0.9
    }
  }, "place-labels");

  map.addLayer({
    id: "aois-circle",
    type: "circle",
    source: "aois",
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 3.0, 13, 5.2, 15, 7.2],
      "circle-color": "#f3a738",
      "circle-stroke-color": "#5a1520",
      "circle-stroke-width": 1.1,
      "circle-opacity": 0.92
    }
  });

  map.addLayer({
    id: "wqm-circle",
    type: "circle",
    source: "wqm",
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 3.5, 14, 6],
      "circle-color": "#0082a8",
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1.5
    }
  });

  map.addLayer({
    id: "facilities-circle",
    type: "circle",
    source: "facilities",
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["case", ["get", "is_hospital"], 7.5, 4.6],
      "circle-color": ["case", ["get", "is_hospital"], "#10b981", "#2dd4bf"],
      "circle-stroke-color": "#12271c",
      "circle-stroke-width": 1.5
    }
  });

  map.addLayer({
    id: "spills-heat",
    type: "heatmap",
    source: "spills",
    layout: { visibility: "none" },
    paint: {
      "heatmap-weight": ["interpolate", ["linear"], ["get", "recurrence_90d"], 1, 0.4, 7, 1],
      "heatmap-intensity": 1.3,
      "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 18, 14, 34],
      "heatmap-color": [
        "interpolate", ["linear"], ["heatmap-density"],
        0, "rgba(230,57,70,0)",
        0.3, "rgba(255,159,67,0.55)",
        0.7, "rgba(230,57,70,0.82)",
        1, "rgba(139,17,34,0.95)"
      ],
      "heatmap-opacity": 0.8
    }
  });

  map.addLayer({
    id: "spills-circle",
    type: "circle",
    source: "spills",
    layout: { visibility: "none" },
    paint: {
      "circle-radius": 4.0,
      "circle-color": "#ff3b47",
      "circle-stroke-color": "#fff",
      "circle-stroke-width": 1
    }
  });

  // Soft highlight halo rings rendered on top of all other map layers
  map.addLayer({
    id: "priorities-halo",
    type: "circle",
    source: "priorities-src",
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 22, 13, 34, 15, 42],
      "circle-color": "rgba(115, 29, 43, 0.22)",
      "circle-stroke-color": "#f3d285",
      "circle-stroke-width": 2.2,
      "circle-stroke-opacity": 0.95
    }
  });

  buildPriorityMarkers(priorities);
  attachMapPopups();
  resetChat();
}

function getPathwayFeatures(pathway) {
  const all = datasets.priorities?.features || [];
  const matched = all.filter(f => f.properties.pathway === pathway);
  return matched.length ? matched : all.slice(0, 5);
}

function buildPriorityMarkers(geojson) {
  for (const feat of geojson.features) {
    const p = feat.properties;
    const el = document.createElement("button");
    el.type = "button";
    el.className = "priority-marker";
    el.textContent = String(p.rank);
    el.setAttribute("aria-label", `Inspect area ${p.rank}: ${p.name}`);
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      openSiteDetail(p.id, true);
    });

    const marker = new maplibregl.Marker({ element: el })
      .setLngLat(feat.geometry.coordinates);

    state.priorityMarkers.set(p.id, { marker, el, feature: feat });
  }
}

function setActivePathwayMarkers(pathway) {
  state.activePathway = pathway;
  const activeFeats = getPathwayFeatures(pathway);
  const src = map.getSource("priorities-src");
  if (src) {
    src.setData({ type: "FeatureCollection", features: activeFeats });
  }
  if (state.activeLayers.has("priorities")) {
    for (const [id, obj] of state.priorityMarkers.entries()) {
      if (obj.feature.properties.pathway === pathway) obj.marker.addTo(map);
      else obj.marker.remove();
    }
  }
}

function setLayerGroupVisible(groupKey, visible) {
  const cb = document.querySelector(`input[data-layer="${groupKey}"]`);
  if (cb) cb.checked = visible;

  if (visible) state.activeLayers.add(groupKey);
  else state.activeLayers.delete(groupKey);

  const countEl = document.getElementById("active-layer-count");
  if (countEl) countEl.textContent = String(state.activeLayers.size);

  if (groupKey === "priorities") {
    if (map.getLayer("priorities-halo")) {
      map.setLayoutProperty("priorities-halo", "visibility", visible ? "visible" : "none");
    }
    for (const obj of state.priorityMarkers.values()) {
      if (visible && obj.feature.properties.pathway === state.activePathway) {
        obj.marker.addTo(map);
      } else {
        obj.marker.remove();
      }
    }
    return;
  }

  for (const id of (LAYER_GROUPS[groupKey] || [])) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
    }
  }
}

function clearAllLayers() {
  for (const key of Object.keys(LAYER_GROUPS)) {
    setLayerGroupVisible(key, false);
  }
}

function attachMapPopups() {
  const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true });

  map.on("click", "aois-circle", (e) => {
    const p = e.features[0].properties;
    popup.setLngLat(e.lngLat).setHTML(`
      <div class="popup-title">${escapeHtml(p.name)}</div>
      <div class="popup-sub">Area of Informality${p.alias ? ` &middot; ${escapeHtml(p.alias)}` : ""}</div>
    `).addTo(map);
  });

  map.on("click", "wqm-circle", (e) => {
    const p = e.features[0].properties;
    popup.setLngLat(e.lngLat).setHTML(`
      <div class="popup-title">${escapeHtml(p.id)} (${escapeHtml(p.type)})</div>
      <div class="popup-sub">${escapeHtml(p.desc)}</div>
    `).addTo(map);
  });

  map.on("click", "facilities-circle", (e) => {
    const p = e.features[0].properties;
    popup.setLngLat(e.lngLat).setHTML(`
      <div class="popup-title">${escapeHtml(p.name)}</div>
      <div class="popup-sub">${escapeHtml(p.addr || "Cape Town Health Facility")}</div>
    `).addTo(map);
  });

  map.on("click", "wards-fill", (e) => {
    const hits = map.queryRenderedFeatures(e.point, {
      layers: ["aois-circle", "wqm-circle", "facilities-circle"].filter(id => map.getLayer(id))
    });
    if (hits.length > 0) return;
    const p = e.features[0].properties;
    popup.setLngLat(e.lngLat).setHTML(`
      <div class="popup-title">Ward ${escapeHtml(p.ward)} &middot; ${escapeHtml(p.region)}</div>
      <div class="popup-sub">Informal areas: <strong>${escapeHtml(p.aoi_count)}</strong> &middot; Drought index: <strong>${escapeHtml(p.drought_change_sim)}</strong></div>
    `).addTo(map);
  });

  for (const lyr of ["aois-circle", "wqm-circle", "facilities-circle"]) {
    map.on("mouseenter", lyr, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", lyr, () => { map.getCanvas().style.cursor = ""; });
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function scrollFeed() {
  const feed = document.getElementById("agent-feed");
  if (feed) feed.scrollTop = feed.scrollHeight;
}

function resetAnalysisPanel() {
  const countEl = document.getElementById("active-step-count");
  const body = document.getElementById("analysis-popover-body");
  if (countEl) countEl.textContent = "0";
  if (body) {
    body.innerHTML = `<p class="popover-empty">Ask a question to view the spatial operations, disaggregations, and distance calculations executed by the agent.</p>`;
  }
}

function renderAnalysisPanel(steps) {
  const countEl = document.getElementById("active-step-count");
  const body = document.getElementById("analysis-popover-body");
  if (countEl) countEl.textContent = String(steps.length);
  if (!body) return;

  body.innerHTML = `
    <section class="accordion analysis-list" aria-label="Executed spatial operations">
      ${steps.map(st => `
        <details class="analysis-step-card">
          <summary><span class="op-tag">${escapeHtml(st.op)}</span>${escapeHtml(st.title)}</summary>
          <p class="analysis-detail">${escapeHtml(st.detail)}</p>
          ${st.formula ? `<code class="analysis-formula">${escapeHtml(st.formula)}</code>` : ""}
        </details>
      `).join("")}
    </section>
  `;
}

function resetChat() {
  clearAllLayers();
  resetAnalysisPanel();
  map.flyTo({ center: [18.565, -33.995], zoom: 10.35, pitch: 22, bearing: -8, duration: 1100 });
  for (const { el } of state.priorityMarkers.values()) el.classList.remove("is-selected");

  const feed = document.getElementById("agent-feed");
  feed.innerHTML = `
    <div class="empty-state" id="empty-state">
      <h2>Ask a spatial question</h2>
      <p>The agent will select relevant City of Cape Town datasets, run spatial analyses, and highlight priority areas on the map.</p>
    </div>
  `;
  const suggestRow = document.getElementById("suggested-row");
  if (suggestRow) suggestRow.hidden = false;
  state.busy = false;
  const sendBtn = document.getElementById("btn-send");
  if (sendBtn) sendBtn.disabled = false;
}

/* ---------------- Clean 3-Step Geospatial Reasoning Workflow ---------------- */

function classifyQuery(text) {
  const q = text.toLowerCase();
  if (/(waste|refuse|clean|dump|bin|collection|dwelling|footprint)/.test(q) && !/(drought|sewer|wastewater|sanitation|watercourse)/.test(q)) {
    return { type: "waste_gap" };
  }
  if (/(drought|sewer|wastewater|sanitation|combined|watercourse|top 5|priorit)/.test(q)) {
    return { type: "drought_sanitation" };
  }
  if (/(bias|under-report|limitation|uncertain|mfuleni|ward 114)/.test(q)) {
    return { type: "site_lookup", siteId: "comb-3" };
  }
  if (/(clinic|hospital|health facilit|tygerberg)/.test(q)) {
    return { type: "clinics" };
  }
  const wardMatch = q.match(/ward\s*(\d+)/);
  if (wardMatch) return { type: "ward_lookup", ward: wardMatch[1] };
  if (/(most informal|highest informal|which ward|count)/.test(q)) return { type: "top_wards" };

  const placeMap = [
    { rx: /(imizamo|hout bay|dontse)/, siteId: "waste-4" },
    { rx: /(nomzamo|lwandle|helderberg|soet)/, siteId: "comb-4" },
    { rx: /(victoria mxenge|site b|khayelitsha)/, siteId: "waste-1" },
    { rx: /(samora|kosovo|philippi|lotus)/, siteId: "comb-1" },
    { rx: /(mfuleni|phola|driftsands|kuils)/, siteId: "comb-3" },
    { rx: /(nyanga|crossroads)/, siteId: "waste-2" },
    { rx: /(dunoon|du noon|siyahlala)/, siteId: "waste-3" }
  ];
  for (const pm of placeMap) {
    if (pm.rx.test(q)) return { type: "site_lookup", siteId: pm.siteId };
  }
  return { type: "waste_gap" };
}

function buildWorkflow(intent) {
  if (intent.type === "waste_gap") {
    const feats = getPathwayFeatures("waste");
    const listHtml = feats.map(f => {
      const fp = f.properties;
      return `
        <button type="button" class="site-row" data-site-id="${fp.id}">
          <span class="site-num">${fp.rank}</span>
          <span>
            <span class="site-name">${escapeHtml(fp.name)}</span>
            <span class="site-meta">${escapeHtml(fp.ward)} &middot; ${escapeHtml(fp.region)}</span>
          </span>
          <span class="flag-pill">Explore &rarr;</span>
        </button>
      `;
    }).join("");

    return {
      step1Text: "Interpreting query: waste collection gaps in dense informal settlements.",
      datasetsToAdd: [
        { key: "aois", label: "Areas of Informality (828)", camera: { center: [18.52, -33.96], zoom: 10.25, pitch: 18, bearing: -5, duration: 1400 } },
        { key: "refuse-beats", label: "Refuse Collection Beats (754)" },
        { key: "buildings", label: "2D Building Footprints (13,054)" }
      ],
      step3Text: "Disaggregating beat coverage to settlement scale and ranking structure-density gaps.",
      analysisSteps: [
        {
          op: "Extraction",
          title: "Extract dwelling features",
          detail: "Extracted 2D roof footprints from Cape Town’s high-resolution aerial imagery and LiDAR baseline across informal zones.",
          formula: "extract(footprints_2d, aerial_8cm, lidar_ndsm)"
        },
        {
          op: "Density",
          title: "Estimate settlement density",
          detail: "Aggregated extracted dwelling footprints within mapped Areas of Informality (828 clusters) to estimate local residential service demand.",
          formula: "density = count(footprints_2d) / settlement_area_km2"
        },
        {
          op: "Overlay",
          title: "Overlay collection coverage",
          detail: "Disaggregated 754 municipal refuse collection beats onto informal settlement polygons and measured distance to scheduled beat boundaries.",
          formula: "spatial_overlay(refuse_beats, aoi_density) + edge_dist"
        },
        {
          op: "Gap Analysis",
          title: "Identify potential service gaps",
          detail: "Ranked five areas across Khayelitsha, Klipfontein, Blaauwberg, and Hout Bay where settlement demand may outpace scheduled collection coverage.",
          formula: "top_k(service_gap_score, k=5)"
        }
      ],
      onAnalyse: () => {
        setActivePathwayMarkers("waste");
        setLayerGroupVisible("priorities", true);
      },
      renderAnswer: () => `
        <p>Five Cape Town areas show potential gaps between informal settlement density and scheduled refuse collection:</p>
        <div class="compact-list">${listHtml}</div>
        <section class="accordion subtle-details" aria-label="Notes and limitations">
          <details>
            <summary>Notes &amp; data limitations</summary>
            <p>Areas of Informality, refuse beats, and 2D building footprints are real City open data. Linking internal service requests, wheelie-bin accounts, and Cleanliness Index drone footage requires a City data-sharing agreement.</p>
          </details>
        </section>
      `,
      afterRender: (container) => {
        container.querySelectorAll(".site-row").forEach(btn => {
          btn.addEventListener("click", () => openSiteDetail(btn.dataset.siteId, true));
        });
      }
    };
  }

  if (intent.type === "drought_sanitation") {
    const feats = getPathwayFeatures("combined");
    const listHtml = feats.map(f => {
      const fp = f.properties;
      return `
        <button type="button" class="site-row" data-site-id="${fp.id}">
          <span class="site-num">${fp.rank}</span>
          <span>
            <span class="site-name">${escapeHtml(fp.name)}</span>
            <span class="site-meta">${escapeHtml(fp.ward)} &middot; ${escapeHtml(fp.region)}</span>
          </span>
          ${fp.bias_flag ? '<span class="flag-pill is-warn">&#9888; Bias flag</span>' : '<span class="flag-pill">Explore &rarr;</span>'}
        </button>
      `;
    }).join("");

    return {
      step1Text: "Interpreting query: combined drought, sanitation, and wastewater risks.",
      datasetsToAdd: [
        { key: "wards-drought", label: "Drought Exposure (Sim)", sim: true, camera: { center: [18.67, -34.00], zoom: 10.15, pitch: 20, bearing: -4, duration: 1500 } },
        { key: "watercourses", label: "Open Watercourses (1,611)" },
        { key: "water-quality", label: "Water Quality Stations (247)" },
        { key: "sewer-spills", label: "Sewer-Spill Incidents (Sim)", sim: true },
        { key: "health-facilities", label: "Health Care Facilities (158)" }
      ],
      step3Text: "Computing watercourse buffers, disaggregating drought exposure, and auditing reporting bias.",
      analysisSteps: [
        {
          op: "Disaggregation",
          title: "Integrate drought indicators",
          detail: "Disaggregated ward-level drought stress indicators onto Cape Town’s informal settlement corridors and nearby water monitoring stations.",
          formula: "spatial_join(areas_of_informality, wards_drought)"
        },
        {
          op: "Distance",
          title: "Map wastewater & watercourse hazards",
          detail: "Computed 300 m proximity buffers between simulated sewer-spill clusters and 1,611 open watercourses (Big Lotus, Kuils, Soet Rivers).",
          formula: "buffer(watercourses, 300m) ∩ sewer_spills_sim"
        },
        {
          op: "Exposure",
          title: "Assess settlement exposure",
          detail: "Combined residential density, drainage proximity, and drought pressure while keeping observed hazards distinct from unlinked clinical outcomes.",
          formula: "tiers = [hazard, exposure, health_unlinked]"
        },
        {
          op: "Bias Audit",
          title: "Prioritise & flag data limitations",
          detail: "Ranked five Cape Flats, Mfuleni, and Helderberg corridors and flagged Ward 114 for potential under-reporting bias rather than low risk.",
          formula: "flag_if(aoi_count > 30 and ticket_rate == low)"
        }
      ],
      onAnalyse: () => {
        setLayerGroupVisible("aois", true);
        setActivePathwayMarkers("combined");
        setLayerGroupVisible("priorities", true);
      },
      renderAnswer: () => `
        <p>Combining drought stress, open drainage canals, and wastewater hazards highlights five Cape Flats, Mfuleni, and Helderberg corridors:</p>
        <div class="compact-list">${listHtml}</div>
        <section class="accordion subtle-details" aria-label="Evidence notes">
          <details>
            <summary>Epidemiological guardrails &amp; notes</summary>
            <p>Observed environmental hazards and exposure vulnerability are kept strictly separate from clinical health outcomes (not yet linked). Click any highlighted area to inspect evidence and data flags.</p>
          </details>
        </section>
      `,
      afterRender: (container) => {
        container.querySelectorAll(".site-row").forEach(btn => {
          btn.addEventListener("click", () => openSiteDetail(btn.dataset.siteId, true));
        });
      }
    };
  }

  if (intent.type === "top_wards") {
    const sorted = [...(datasets.wards?.features || [])]
      .sort((a, b) => (b.properties.aoi_count || 0) - (a.properties.aoi_count || 0))
      .slice(0, 5);
    return {
      step1Text: "Interpreting query: count informal areas per ward.",
      datasetsToAdd: [
        { key: "wards-drought", label: "City Wards (118)", camera: { center: [18.58, -33.96], zoom: 10.4, pitch: 20, duration: 1200 } },
        { key: "aois", label: "Areas of Informality (828)" }
      ],
      step3Text: "Aggregating 828 informal points across 118 municipal wards.",
      analysisSteps: [
        {
          op: "Spatial Join",
          title: "Point-in-Polygon Aggregation",
          detail: "Joined all 828 official Areas of Informality points against 118 municipal ward polygons.",
          formula: "group_by(ward_id, count(aoi_points))"
        },
        {
          op: "Ranking",
          title: "Top 5 Ward Sort",
          detail: "Sorted municipal wards in descending order of mapped informal cluster counts.",
          formula: "order_by(aoi_count DESC) limit 5"
        }
      ],
      renderAnswer: () => `
        <p>Top 5 Cape Town wards by mapped Areas of Informality (real City open data):</p>
        <div class="compact-list">
          ${sorted.map((w, i) => `
            <div class="site-row">
              <span class="site-num">${i + 1}</span>
              <span><span class="site-name">Ward ${escapeHtml(w.properties.ward)} &middot; ${escapeHtml(w.properties.region)}</span><span class="site-meta">${w.properties.aoi_count} informal areas</span></span>
            </div>
          `).join("")}
        </div>
      `
    };
  }

  if (intent.type === "clinics") {
    const count = datasets.facilities?.features?.length || 158;
    return {
      step1Text: "Interpreting query: locate municipal clinics and hospitals.",
      datasetsToAdd: [
        { key: "health-regions", label: "City Health Regions (8)", camera: { center: [18.615, -33.975], zoom: 11.4, pitch: 22, duration: 1300 } },
        { key: "health-facilities", label: `Health Care Facilities (${count})` }
      ],
      step3Text: "Mapping facility distribution across Cape Town’s 8 Health Regions.",
      analysisSteps: [
        {
          op: "Filter",
          title: "Health Facility Classification",
          detail: `Loaded ${count} real City clinics, community day centres, and referral hospitals.`,
          formula: "classify(facilities, hospital vs clinic)"
        }
      ],
      renderAnswer: () => `
        <p>Mapped <strong>${count} real health facilities</strong> (including Tygerberg and Khayelitsha Hospitals). Click any green marker on the map for details.</p>
      `
    };
  }

  if (intent.type === "ward_lookup") {
    const w = datasets.wards?.features?.find(f => String(f.properties.ward) === String(intent.ward));
    let cam = null;
    if (w) {
      const ring = w.geometry.type === "Polygon" ? w.geometry.coordinates[0] : w.geometry.coordinates[0][0];
      cam = {
        center: [ring.reduce((s, c) => s + c[0], 0) / ring.length, ring.reduce((s, c) => s + c[1], 0) / ring.length],
        zoom: 13.1, pitch: 26, duration: 1300
      };
    }
    return {
      step1Text: `Interpreting query: inspect Ward ${intent.ward}.`,
      datasetsToAdd: [
        { key: "wards-drought", label: `Ward ${intent.ward} Boundary`, camera: cam },
        { key: "aois", label: "Areas of Informality" },
        { key: "watercourses", label: "Open Watercourses" }
      ],
      step3Text: `Extracting spatial counts for Ward ${intent.ward}.`,
      analysisSteps: [
        {
          op: "Subset",
          title: `Ward ${intent.ward} Extraction`,
          detail: "Selected ward polygon and intersected mapped informal clusters and watercourses.",
          formula: `select(wards, id == "${intent.ward}")`
        }
      ],
      renderAnswer: () => w
        ? `<p><strong>Ward ${escapeHtml(w.properties.ward)} (${escapeHtml(w.properties.region)})</strong> has <strong>${w.properties.aoi_count} mapped informal areas</strong> (open data) and an illustrative drought index of <strong>${w.properties.drought_change_sim}/100</strong>.</p>`
        : `<p>Ward ${escapeHtml(intent.ward)} was not found. Try Ward 89, Ward 33, Ward 74, Ward 85, or Ward 114.</p>`
    };
  }

  if (intent.type === "site_lookup") {
    const feat = datasets.priorities?.features?.find(f => f.properties.id === intent.siteId);
    return {
      step1Text: `Interpreting query: inspect ${feat?.properties?.name || "selected site"}.`,
      datasetsToAdd: [
        { key: "aois", label: "Areas of Informality" },
        { key: "watercourses", label: "Open Watercourses" },
        { key: "buildings", label: "2D Building Footprints", camera: feat ? { center: feat.geometry.coordinates, zoom: feat.properties.zoom || 14.3, pitch: 34, duration: 1400 } : null }
      ],
      step3Text: "Compiling site-level evidence and checking data flags.",
      analysisSteps: [
        {
          op: "Drill-Down",
          title: "Local Neighbourhood Profile",
          detail: `Intersected building footprints, nearby watercourses, and water stations for ${feat?.properties?.name || "site"}.`,
          formula: `profile(site="${feat?.properties?.ward}")`
        }
      ],
      onAnalyse: () => {
        if (feat) {
          setActivePathwayMarkers(feat.properties.pathway);
          setLayerGroupVisible("priorities", true);
        }
      },
      renderAnswer: () => renderSiteDetailHtml(feat.properties),
      afterRender: (container) => wireSiteDetail(container, feat.properties.id)
    };
  }

  return buildWorkflow({ type: "waste_gap" });
}

async function handleQuery(queryText) {
  const clean = queryText.trim();
  if (!clean || state.busy) return;

  state.busy = true;
  const sendBtn = document.getElementById("btn-send");
  if (sendBtn) sendBtn.disabled = true;

  document.getElementById("empty-state")?.remove();
  const feed = document.getElementById("agent-feed");

  // User message
  const userEl = document.createElement("div");
  userEl.className = "user-bubble";
  userEl.textContent = clean;
  feed.appendChild(userEl);
  scrollFeed();

  const wf = buildWorkflow(classifyQuery(clean));
  const t0 = performance.now();

  // Agent turn container with clean 3-step progress
  const turnEl = document.createElement("div");
  turnEl.className = "agent-turn";
  const boxId = `proc-${Date.now()}`;

  const ops = wf.analysisSteps || [];

  // Start with an empty process list — every step, dataset chip, and analytical operation
  // is injected dynamically in real time as it happens (no pre-rendered greyed-out future steps!)
  turnEl.innerHTML = `
    <section class="accordion" aria-label="Agent reasoning process">
      <details class="process-box" id="${boxId}" open>
        <summary>Processing question…</summary>
        <ol class="process-steps" id="steps-${boxId}"></ol>
      </details>
    </section>
    <div class="agent-answer"></div>
  `;
  feed.appendChild(turnEl);
  scrollFeed();

  const detailsEl = document.getElementById(boxId);
  const summaryEl = detailsEl.querySelector("summary");
  const stepsList = document.getElementById(`steps-${boxId}`);

  // Reset map layers & analysis counter cleanly before streaming this query's workflow
  clearAllLayers();
  resetAnalysisPanel();

  // STEP 1: Stream in "Process question" (~1.3s)
  const s1 = document.createElement("li");
  s1.className = "p-step is-active";
  s1.innerHTML = `<span class="p-dot">1</span><div class="p-step-body">${escapeHtml(wf.step1Text)}</div>`;
  stepsList.appendChild(s1);
  summaryEl.textContent = "Processing question…";
  scrollFeed();
  await sleep(1300);
  s1.classList.remove("is-active");
  s1.classList.add("is-done");
  s1.querySelector(".p-dot").textContent = "\u2713";

  // STEP 2: Stream in "Adding datasets" & append each dataset chip one by one as its layer appears on the map
  const s2 = document.createElement("li");
  s2.className = "p-step is-active";
  s2.innerHTML = `<span class="p-dot">2</span><div class="p-step-body"><span>Adding relevant datasets to map:</span><div class="added-layers"></div></div>`;
  stepsList.appendChild(s2);
  const layersWrap = s2.querySelector(".added-layers");
  summaryEl.textContent = "Identifying relevant datasets…";
  scrollFeed();
  await sleep(450);

  for (let i = 0; i < wf.datasetsToAdd.length; i++) {
    const d = wf.datasetsToAdd[i];
    summaryEl.textContent = `Loading ${d.label}…`;
    setLayerGroupVisible(d.key, true);
    if (d.camera) map.flyTo(d.camera);

    const chip = document.createElement("span");
    chip.className = `layer-chip${d.sim ? " is-sim" : ""}`;
    chip.textContent = `+ ${d.label}`;
    layersWrap.appendChild(chip);
    scrollFeed();
    await sleep(800);
  }
  s2.classList.remove("is-active");
  s2.classList.add("is-done");
  s2.querySelector(".p-dot").textContent = "\u2713";

  // STEP 3: Stream in each analytical operation ONE BY ONE in real time BEFORE key sites appear!
  const s3 = document.createElement("li");
  s3.className = "p-step is-active";
  s3.innerHTML = `<span class="p-dot">3</span><div class="p-step-body"><span>Running spatial analysis:</span><ul class="inline-ops"></ul></div>`;
  stepsList.appendChild(s3);
  const opsList = s3.querySelector(".inline-ops");
  scrollFeed();
  await sleep(350);

  const completedOps = [];
  for (let j = 0; j < ops.length; j++) {
    const op = ops[j];
    summaryEl.textContent = `Running: ${op.title}…`;

    const opLi = document.createElement("li");
    opLi.className = "inline-op is-running";
    opLi.innerHTML = `
      <details>
        <summary>
          <span class="op-state-icon">&bull;</span>
          <span class="op-tag">${escapeHtml(op.op)}</span>
          <span>${escapeHtml(op.title)}</span>
        </summary>
        <p class="inline-op-detail">${escapeHtml(op.detail)}</p>
        ${op.formula ? `<code class="analysis-formula">${escapeHtml(op.formula)}</code>` : ""}
      </details>
    `;
    opsList.appendChild(opLi);
    scrollFeed();

    await sleep(1050);

    opLi.classList.remove("is-running");
    opLi.classList.add("is-done");
    opLi.querySelector(".op-state-icon").textContent = "\u2713";
    completedOps.push(op);
    renderAnalysisPanel(completedOps);
  }

  if (wf.onAnalyse) wf.onAnalyse();
  s3.classList.remove("is-active");
  s3.classList.add("is-done");
  s3.querySelector(".p-dot").textContent = "\u2713";

  // Display key sites & collapse completed analysis into an expandable drawer to interrogate further
  const sec = Math.round((performance.now() - t0) / 1000);
  summaryEl.textContent = `Analysis complete (${ops.length} steps \u00B7 ${wf.datasetsToAdd.length} datasets \u00B7 ${sec}s) — inspect`;

  const answerEl = turnEl.querySelector(".agent-answer");
  answerEl.innerHTML = wf.renderAnswer();
  if (wf.afterRender) wf.afterRender(answerEl);
  scrollFeed();

  await sleep(750);
  detailsEl.open = false;

  state.busy = false;
  if (sendBtn) sendBtn.disabled = false;
  scrollFeed();
}

function renderSiteDetailHtml(p) {
  return `
    <div class="site-detail">
      <button type="button" class="btn-zoom-out" data-zoom-out="true">&larr; Back to city view</button>
      <h3>#${p.rank} ${escapeHtml(p.name)}</h3>
      ${p.bias_flag ? `<div class="bias-note" role="alert"><strong>Bias flag:</strong> ${escapeHtml(p.bias_warning)}</div>` : ""}
      <p>${escapeHtml(p.hazard_summary)}</p>
      <section class="accordion subtle-details" aria-label="Site details">
        <details>
          <summary>Suggested follow-up</summary>
          <p>${escapeHtml(p.recommended_action)}</p>
        </details>
        <details>
          <summary>Sources &amp; limitations</summary>
          <p><strong>City GIS:</strong> ${escapeHtml(p.aoi_refs)} &middot; ${escapeHtml(p.nearest_wqm)} &middot; ${escapeHtml(p.nearest_clinic)}. ${escapeHtml(p.uncertainty_note)}</p>
        </details>
      </section>
    </div>
  `;
}

function wireSiteDetail(container) {
  container.querySelector('[data-zoom-out="true"]')?.addEventListener("click", () => {
    for (const { el } of state.priorityMarkers.values()) el.classList.remove("is-selected");
    const cam = state.activePathway === "combined"
      ? { center: [18.67, -34.00], zoom: 10.15, pitch: 20, bearing: -4, duration: 1400 }
      : { center: [18.52, -33.96], zoom: 10.25, pitch: 18, bearing: -5, duration: 1400 };
    map.flyTo(cam);
  });
}

function openSiteDetail(siteId, shouldFly) {
  const feat = datasets.priorities?.features?.find(f => f.properties.id === siteId);
  if (!feat) return;

  for (const [id, obj] of state.priorityMarkers.entries()) {
    obj.el.classList.toggle("is-selected", id === siteId);
  }
  setLayerGroupVisible("buildings", true);
  if (shouldFly) {
    map.flyTo({ center: feat.geometry.coordinates, zoom: feat.properties.zoom || 14.4, pitch: 36, duration: 1500 });
  }

  const feed = document.getElementById("agent-feed");
  const wrap = document.createElement("div");
  wrap.className = "agent-turn";
  wrap.innerHTML = renderSiteDetailHtml(feat.properties);
  wireSiteDetail(wrap, siteId);
  feed.appendChild(wrap);
  scrollFeed();
}

/* ---------------- Event Listeners ---------------- */

const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const devNotice = document.getElementById("dev-notice");

const EXAMPLE_PROMPTS = Array.from(document.querySelectorAll(".suggest-chip"))
  .map(btn => btn.dataset.prompt || "");

function normalizePrompt(str) {
  return String(str || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function isExamplePrompt(text) {
  const norm = normalizePrompt(text);
  return EXAMPLE_PROMPTS.some(p => normalizePrompt(p) === norm);
}

function showDevelopmentReply(userText) {
  document.getElementById("empty-state")?.remove();
  const feed = document.getElementById("agent-feed");

  const userEl = document.createElement("div");
  userEl.className = "user-bubble";
  userEl.textContent = userText;
  feed.appendChild(userEl);

  const turnEl = document.createElement("div");
  turnEl.className = "agent-turn";
  turnEl.innerHTML = `
    <div class="agent-answer">
      <div class="bias-note" role="status">
        This platform is currently in development and is limited to the example questions at this time. Please select one of the example questions below to explore the interactive workflow.
      </div>
    </div>
  `;
  feed.appendChild(turnEl);
  scrollFeed();
}

chatInput?.addEventListener("input", () => {
  if (!devNotice) return;
  const val = chatInput.value.trim();
  devNotice.hidden = val.length === 0;
});

chatForm?.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = chatInput.value.trim();
  if (!q || state.busy) return;
  chatInput.value = "";
  if (isExamplePrompt(q)) {
    if (devNotice) devNotice.hidden = true;
    handleQuery(q);
  } else {
    if (devNotice) devNotice.hidden = false;
    showDevelopmentReply(q);
  }
});

chatInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

// Clicking an example prompt hides any notice and runs the workflow cleanly
document.querySelectorAll(".suggest-chip").forEach(btn => {
  btn.addEventListener("click", () => {
    if (state.busy) return;
    if (devNotice) devNotice.hidden = true;
    if (chatInput) chatInput.value = "";
    handleQuery(btn.dataset.prompt);
  });
});

document.getElementById("btn-reset")?.addEventListener("click", () => {
  if (devNotice) devNotice.hidden = true;
  if (chatInput) chatInput.value = "";
  resetChat();
});

document.querySelectorAll('input[type="checkbox"][data-layer]').forEach(cb => {
  cb.addEventListener("change", () => setLayerGroupVisible(cb.dataset.layer, cb.checked));
});

map.on("load", () => {
  loadAllData().catch(err => {
    console.error("Failed loading Cape Town GIS layers:", err);
  });
});

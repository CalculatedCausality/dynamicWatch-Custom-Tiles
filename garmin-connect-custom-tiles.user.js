// ==UserScript==
// @name         Garmin Connect Course Map Layers
// @namespace    https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles/garmin
// @version      1.0.0
// @description  Add imagery, topographic maps, Queensland terrain and overlays beneath your course in Garmin Connect.
// @homepageURL  https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles
// @updateURL    https://raw.githubusercontent.com/CalculatedCausality/dynamicWatch-Custom-Tiles/main/garmin-connect-custom-tiles.meta.js
// @downloadURL  https://raw.githubusercontent.com/CalculatedCausality/dynamicWatch-Custom-Tiles/main/garmin-connect-custom-tiles.user.js
// @match        https://connect.garmin.com/app/course/edit/*
// @run-at       document-idle
// @noframes
// @grant        GM_xmlhttpRequest
// @connect      spatial-img.information.qld.gov.au
// @connect      spatial-gis.information.qld.gov.au
// @connect      server.arcgisonline.com
// ==/UserScript==
(() => {
  // src/ui/map-bar.js
  function mountMapBar(map, bar) {
    const container = map.getContainer();
    let dock = container.querySelector(":scope > .dw-map-bars");
    if (!dock) {
      dock = document.createElement("div");
      dock.className = "dw-map-bars";
      dock.style.cssText = "position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:1160;display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;width:clamp(240px,calc(100% - 104px),720px);max-width:calc(100% - 12px);max-height:calc(100% - 24px - var(--dw-toolbar-space, 50px) - env(safe-area-inset-bottom, 0px))";
      container.appendChild(dock);
    }
    Object.assign(bar.style, {
      pointerEvents: "auto",
      background: "rgba(255,255,255,.95)",
      borderRadius: "6px",
      boxShadow: "0 1px 6px rgba(0,0,0,.35)",
      boxSizing: "border-box",
      maxWidth: "100%"
    });
    dock.appendChild(bar);
    return () => {
      bar.remove();
      if (!dock.childElementCount) dock.remove();
    };
  }

  // src/utils/http.js
  function gmGet(url, opts, cb) {
    if (typeof opts === "function") {
      cb = opts;
      opts = {};
    }
    opts = opts || {};
    const handle = { aborted: false, _xhr: null };
    const req = GM_xmlhttpRequest({
      method: opts.method || "GET",
      url,
      headers: opts.headers || {},
      data: opts.data,
      responseType: opts.responseType,
      timeout: opts.timeout || 25e3,
      anonymous: opts.anonymous === false ? false : true,
      onload: (r) => {
        if (handle.aborted) return;
        cb(null, r);
      },
      onerror: () => {
        if (handle.aborted) return;
        cb(new Error("network"), null);
      },
      ontimeout: () => {
        if (handle.aborted) return;
        cb(new Error("timeout"), null);
      }
    });
    handle._xhr = req;
    return handle;
  }
  function gmCancel(handle) {
    if (!handle || handle.aborted) return;
    handle.aborted = true;
    if (handle._xhr && typeof handle._xhr.abort === "function") {
      try {
        handle._xhr.abort();
      } catch (_) {
      }
    }
  }
  var _CACHE_TTL = {
    CAD_ADDRESS: 30 * 24 * 3600 * 1e3,
    OTH_LOCATIONS: 7 * 24 * 3600 * 1e3,
    OTH_PROPERTY: 6 * 3600 * 1e3,
    OTH_EVENTS: 24 * 3600 * 1e3,
    SCC_DETAIL: 6 * 3600 * 1e3
  };

  // src/lidar/request.js
  function requestQueue({ name, limit, timeout, abortError: abortError2 }) {
    const waiting2 = [], running = /* @__PURE__ */ new Map();
    const pump = () => {
      while (running.size < limit && waiting2.length) waiting2.shift()();
    };
    return {
      /** Resolves to read(response). `signal` cancels it queued or in flight. */
      get: (url, query, read, signal, responseType) => new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(abortError2());
          return;
        }
        let handle, settled = false;
        const settle = (fn, value) => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener("abort", onAbort);
          const freed = running.delete(start);
          fn(value);
          if (!freed) return;
          if (signal?.aborted) queueMicrotask(pump);
          else pump();
        };
        const onAbort = () => {
          const at = waiting2.indexOf(start);
          if (at >= 0) waiting2.splice(at, 1);
          gmCancel(handle);
          settle(reject, abortError2());
        };
        const start = () => {
          running.set(start, signal);
          try {
            handle = gmGet(url + "?" + new URLSearchParams(query), { responseType, timeout }, (err, r) => {
              try {
                if (err) throw new Error(name + ": " + err.message);
                if (!r) throw new Error(name + ": empty response");
                if (r.status !== 200) throw new Error(name + ": HTTP " + r.status);
                settle(resolve, read(r));
              } catch (error) {
                settle(reject, error);
              }
            });
          } catch (error) {
            settle(reject, error);
          }
        };
        signal?.addEventListener("abort", onAbort);
        waiting2.push(start);
        pump();
      }),
      /** Whether a request with this signal has been sent and not finished. */
      sent: (signal) => [...running.values()].includes(signal)
    };
  }

  // src/lidar/share.js
  function share(jobs, key, run, signal, abortError2, grace2) {
    if (signal?.aborted) return Promise.reject(abortError2());
    let job = jobs.get(key);
    if (!job) {
      const controller = new AbortController();
      job = { waiters: 0, controller };
      jobs.set(key, job);
      const forget = () => {
        clearTimeout(job.cancel);
        if (jobs.get(key) === job) jobs.delete(key);
      };
      controller.signal.addEventListener("abort", forget);
      job.promise = run(controller.signal);
      job.promise.then(forget, forget);
    }
    clearTimeout(job.cancel);
    job.waiters++;
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, value) => {
        if (done) return;
        done = true;
        job.waiters--;
        signal?.removeEventListener("abort", onAbort);
        fn(value);
      };
      const onAbort = () => {
        finish(reject, abortError2());
        if (job.waiters) return;
        const wait = grace2?.(job.controller.signal);
        if (wait) job.cancel = setTimeout(() => job.controller.abort(), wait);
        else job.controller.abort();
      };
      signal?.addEventListener("abort", onAbort);
      job.promise.then((value) => finish(resolve, value), (error) => finish(reject, error));
    });
  }

  // src/lidar/tiff.js
  var TYPE_BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  var MAX_CELLS = 4096 * 4096;
  function decodeFloatTiff(buffer) {
    const view = new DataView(buffer);
    const bytes = view.byteLength;
    const bad = (why) => new Error("TIFF: " + why);
    const order = bytes >= 8 ? view.getUint16(0) : 0;
    if (order !== 18761 && order !== 19789) throw bad("not a TIFF image");
    const le = order === 18761;
    if (view.getUint16(2, le) !== 42) throw bad("unsupported TIFF version");
    const tags = /* @__PURE__ */ new Map();
    const dir = view.getUint32(4, le);
    if (dir + 2 > bytes) throw bad("truncated directory");
    const entries = view.getUint16(dir, le);
    if (dir + 2 + entries * 12 > bytes) throw bad("truncated directory");
    for (let i = 0; i < entries; i++) {
      const at = dir + 2 + i * 12;
      const type = view.getUint16(at + 2, le), count = view.getUint32(at + 4, le);
      const size = (TYPE_BYTES[type] || 0) * count;
      const from = size > 4 ? view.getUint32(at + 8, le) : at + 8;
      if (from + size > bytes) throw bad("truncated tag");
      tags.set(view.getUint16(at, le), { type, count, from });
    }
    const numbers = (id) => {
      const tag = tags.get(id);
      if (!tag) return [];
      const read = { 1: "getUint8", 3: "getUint16", 4: "getUint32", 12: "getFloat64" }[tag.type];
      if (!read) throw bad("unexpected type for tag " + id);
      return Array.from({ length: tag.count }, (_, i) => view[read](tag.from + i * TYPE_BYTES[tag.type], le));
    };
    const number = (id, fallback) => {
      const [value] = numbers(id);
      return value === void 0 ? fallback : value;
    };
    const text = (id) => {
      const tag = tags.get(id);
      if (!tag) return "";
      let out = "";
      for (let i = 0; i < tag.count; i++) {
        const code = view.getUint8(tag.from + i);
        if (code) out += String.fromCharCode(code);
      }
      return out.trim();
    };
    const width = number(256, 0), height = number(257, 0);
    if (!width || !height || width * height > MAX_CELLS) throw bad("invalid image size");
    if (number(258, 1) !== 32 || number(339, 1) !== 3 || number(277, 1) !== 1) throw bad("expected one 32-bit float band");
    if (number(259, 1) !== 1) throw bad("unsupported compression " + number(259, 1));
    const tiled = tags.has(324);
    const blockWidth = tiled ? number(322, 0) : width;
    const blockHeight = tiled ? number(323, 0) : Math.min(number(278, height), height);
    if (!blockWidth || !blockHeight) throw bad("invalid block size");
    const offsets = numbers(tiled ? 324 : 273), counts = numbers(tiled ? 325 : 279);
    const across = Math.ceil(width / blockWidth), down = Math.ceil(height / blockHeight);
    if (offsets.length !== across * down || counts.length !== offsets.length) throw bad("missing image blocks");
    const declared = text(42113);
    const noData = declared === "" ? NaN : Number(declared);
    const heights = new Float32Array(width * height).fill(NaN);
    for (let block = 0; block < offsets.length; block++) {
      if (offsets[block] === 0 && counts[block] === 0) continue;
      const left = block % across * blockWidth, top = Math.floor(block / across) * blockHeight;
      const rows = Math.min(blockHeight, height - top), cols = Math.min(blockWidth, width - left);
      const needed = ((rows - 1) * blockWidth + cols) * 4;
      if (counts[block] < needed || offsets[block] + needed > bytes) throw bad("truncated image block");
      for (let y = 0; y < rows; y++) {
        let from = offsets[block] + y * blockWidth * 4;
        let to = (top + y) * width + left;
        for (let x = 0; x < cols; x++, from += 4, to++) {
          const value = view.getFloat32(from, le);
          if (value !== noData && Number.isFinite(value)) heights[to] = value;
        }
      }
    }
    const scale = numbers(33550), tie = numbers(33922);
    const origin = scale.length >= 2 && tie.length >= 6 ? { west: tie[3] - tie[0] * scale[0], north: tie[4] + tie[1] * scale[1], cellX: scale[0], cellY: scale[1] } : null;
    return { width, height, heights, origin };
  }

  // src/lidar/source.js
  var SERVICE = "https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/DEM_TimeSeries_AllUsers/ImageServer";
  var WORLD = 20037508342789244e-9;
  var TILE = 256;
  var TERRAIN_BOUNDS = [137.8, -29.25, 154, -9];
  var TERRAIN_ZOOM = 17;
  var TERRAIN_PAD = 16;
  var TERRAIN_WIDTH = TILE + 2 * TERRAIN_PAD;
  var CACHE_MAX = 80;
  var COMPARISON_MAX = 288;
  function comparisonLimit(size) {
    const cells = size ? Math.ceil(size.x / TILE) * Math.ceil(size.y / TILE) : 0;
    return Math.min(COMPARISON_MAX, 2 * Math.max(CACHE_MAX, 4 * cells) + 32);
  }
  var abortError = () => {
    const error = new Error("Terrain request cancelled");
    error.name = "AbortError";
    return error;
  };
  var queue = requestQueue({ name: "Queensland terrain", limit: 4, timeout: 3e4, abortError });
  function parseJson(text) {
    const data = JSON.parse(text);
    if (data.error) throw new Error("Queensland terrain: " + (data.error.message || "service error"));
    return data;
  }
  var readJson = (r) => parseJson(r.responseText);
  function imageBytes({ response: buffer }) {
    if (!buffer || !buffer.byteLength) throw new Error("Queensland terrain: empty response");
    if (new Uint8Array(buffer)[0] === 123) {
      parseJson(new TextDecoder().decode(buffer));
      throw new Error("Queensland terrain: no image returned");
    }
    return buffer;
  }
  var grace = (jobSignal) => queue.sent(jobSignal) ? 300 : 0;
  var _rasterIds = /* @__PURE__ */ new Map();
  var _idJobs = /* @__PURE__ */ new Map();
  async function rasterIds(survey, signal) {
    if (!_rasterIds.has(survey)) {
      await share(_idJobs, survey, async (jobSignal) => {
        const data = await queue.get(SERVICE + "/query", {
          where: "name='" + survey.replace(/'/g, "''") + "'",
          returnIdsOnly: "true",
          f: "json"
        }, readJson, jobSignal);
        const ids = data.objectIds || [];
        if (!ids.length) throw new Error("Queensland terrain: survey not available: " + survey);
        _rasterIds.set(survey, ids);
      }, signal, abortError);
    }
    return _rasterIds.get(survey);
  }
  function terrainTileFrame({ x, y, z }) {
    const tiles2 = 2 ** z;
    if (![x, y, z].every(Number.isInteger) || z < 0 || z > 24 || x < 0 || y < 0 || x >= tiles2 || y >= tiles2) {
      throw new RangeError("Invalid terrain tile " + [z, x, y].join("/"));
    }
    const cell = 2 * WORLD / tiles2 / TILE;
    const west = -WORLD + (x * TILE - TERRAIN_PAD - 0.5) * cell;
    const north = WORLD - (y * TILE - TERRAIN_PAD - 0.5) * cell;
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / tiles2)));
    return {
      west,
      north,
      cell,
      step: cell * Math.cos(latitude),
      bbox: [west, north - TERRAIN_WIDTH * cell, west + TERRAIN_WIDTH * cell, north]
    };
  }
  async function fetchTile(tile, survey, signal) {
    const frame = terrainTileFrame(tile);
    const query = {
      bbox: frame.bbox.join(","),
      bboxSR: "3857",
      imageSR: "3857",
      size: TERRAIN_WIDTH + "," + TERRAIN_WIDTH,
      format: "tiff",
      pixelType: "F32",
      noData: "-9999",
      interpolation: "RSP_BilinearInterpolation",
      f: "image"
    };
    if (survey !== "latest") {
      query.mosaicRule = JSON.stringify({
        mosaicMethod: "esriMosaicLockRaster",
        lockRasterIds: await rasterIds(survey, signal)
      });
    }
    const image = decodeFloatTiff(await queue.get(SERVICE + "/exportImage", query, imageBytes, signal, "arraybuffer"));
    const { origin } = image, tolerance = frame.cell * 0.01;
    if (image.width !== TERRAIN_WIDTH || image.height !== TERRAIN_WIDTH || !origin || Math.abs(origin.west - frame.west) > tolerance || Math.abs(origin.north - frame.north) > tolerance || Math.abs(origin.cellX - frame.cell) * TERRAIN_WIDTH > tolerance || Math.abs(origin.cellY - frame.cell) * TERRAIN_WIDTH > tolerance) {
      throw new Error("Queensland terrain: image does not match the requested tile");
    }
    return { heights: image.heights, width: TERRAIN_WIDTH, step: frame.step };
  }
  function createTerrainSource() {
    const cache = /* @__PURE__ */ new Map(), jobs = /* @__PURE__ */ new Map();
    let limit = CACHE_MAX;
    function trim() {
      while (cache.size > limit) cache.delete(cache.keys().next().value);
    }
    return {
      // size: the map's Leaflet getSize() in CSS pixels.
      set3dComparison(survey, reference, size) {
        limit = reference ? comparisonLimit(size) : CACHE_MAX;
        if (!reference) {
          for (const [key, entry] of cache)
            if (entry.survey !== survey) cache.delete(key);
        }
        trim();
      },
      async load({ x, y, z }, survey = "latest", signal) {
        if (signal && signal.aborted) throw abortError();
        const key = z + "/" + x + "/" + y + "/" + survey;
        const hit = cache.get(key);
        if (hit) {
          cache.delete(key);
          cache.set(key, hit);
          return hit.tile;
        }
        return share(jobs, key, async (jobSignal) => {
          const tile = await fetchTile({ x, y, z }, survey, jobSignal);
          if (jobSignal.aborted) throw abortError();
          cache.set(key, { tile, survey });
          trim();
          return tile;
        }, signal, abortError, grace);
      },
      clear() {
        cache.clear();
        limit = CACHE_MAX;
        for (const job of jobs.values()) job.controller.abort();
      }
    };
  }
  async function surveysAt(lat, lng, signal) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new RangeError("Invalid survey position");
    const data = await queue.get(SERVICE + "/query", {
      where: "product_type=8 AND res_value<=1",
      geometry: JSON.stringify({ x: lng, y: lat }),
      geometryType: "esriGeometryPoint",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      groupByFieldsForStatistics: "name,year,zorder",
      outStatistics: JSON.stringify([{ statisticType: "count", onStatisticField: "objectid", outStatisticFieldName: "rasters" }]),
      f: "json"
    }, readJson, signal);
    if (!Array.isArray(data.features)) throw new Error("Queensland terrain: unexpected survey list");
    const surveys = /* @__PURE__ */ new Map();
    for (const { attributes: a } of data.features) if (a.name && !surveys.has(a.name)) surveys.set(a.name, a);
    return [...surveys.values()].sort((a, b) => (b.year || 0) - (a.year || 0) || (a.zorder || 0) - (b.zorder || 0)).map((a) => ({ id: a.name, label: surveyLabel(a.name, a.year) }));
  }
  function surveyLabel(name, year) {
    const label = name.replace(/_(LGA|Prj|Twn|Rgn|Ctl|GA|ComGov)(?=_|$)/gi, "").replace(/_/g, " ").trim();
    return year && !label.includes(String(year)) ? label + " " + year : label;
  }

  // src/utils/tile-geometry.js
  function tileToBBox4326(z, x, y) {
    const n = Math.pow(2, z);
    const lon1 = x / n * 360 - 180;
    const lon2 = (x + 1) / n * 360 - 180;
    const lat1 = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
    const lat2 = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 1) / n))) * 180 / Math.PI;
    return { minLon: lon1, minLat: lat2, maxLon: lon2, maxLat: lat1 };
  }
  var _MERC_ORIGIN = 200375083428e-4;
  var _MERC_FULL = 2 * _MERC_ORIGIN;
  function tileToBBox3857(z, x, y) {
    const n = Math.pow(2, z);
    const tw = _MERC_FULL / n;
    const west = -_MERC_ORIGIN + x * tw;
    const east = west + tw;
    const north = _MERC_ORIGIN - y * tw;
    const south = north - tw;
    return { west, south, east, north };
  }

  // src/garmin/catalog.js
  var ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
  var QLD = "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/";
  var QLD_CREDIT = "© State of Queensland (Department of Resources)";
  var ESRI_REF_CREDIT = "Labels © Esri, HERE, Garmin, OpenStreetMap contributors";
  var tiles = (service) => ({ z, x, y }) => `${service}/MapServer/tile/${z}/${y}/${x}`;
  var drawn = (service, params) => ({ z, x, y }) => {
    const b = tileToBBox3857(z, x, y);
    return `${QLD}${service}/MapServer/export?bbox=${b.west},${b.south},${b.east},${b.north}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image` + params;
  };
  var dynamicLayers = (layers) => "&dynamicLayers=" + encodeURIComponent(JSON.stringify(layers));
  var mapLayer = (mapLayerId) => ({ type: "mapLayer", mapLayerId });
  var ROADS = [21, 22, 23, 10].map((id) => ({
    id,
    source: mapLayer(id),
    drawingInfo: { showLabels: true }
  }));
  var TRACK = "class IN ('Track','Walkway')";
  var OPEN = "(user_access IS NULL OR user_access NOT IN ('Private','Restricted'))";
  var NOT_FOOT = "(sub_class IS NULL OR sub_class <> 'Non vehicular track')";
  var TRACKS = [
    ["Private or restricted", `${TRACK} AND user_access IN ('Private','Restricted')`, [220, 38, 38], "esriSLSDash", 1.5],
    ["Closed", `${TRACK} AND ${OPEN} AND trafficability = 'Closed'`, [220, 38, 38], "esriSLSDot", 2],
    ["Walking", `${OPEN} AND ((class = 'Track' AND (trafficability IN ('Pedestrian','Horse','Shared') OR sub_class = 'Non vehicular track')) OR class = 'Walkway')`, [22, 163, 74], "esriSLSDash", 2.25],
    ["Vehicle", `class = 'Track' AND ${OPEN} AND trafficability IN ('4WD','2WD','Regular vehicle') AND ${NOT_FOOT}`, [146, 64, 14], "esriSLSDash", 2.25],
    ["Other", `class = 'Track' AND ${OPEN} AND (trafficability IS NULL OR trafficability = 'Unknown') AND ${NOT_FOOT}`, [120, 113, 108], "esriSLSDash", 1.75]
  ].map(([label, where, rgb, style, width], i) => ({
    id: 101 + i,
    source: mapLayer(10),
    definitionExpression: where,
    drawingInfo: {
      renderer: { type: "simple", label, symbol: { type: "esriSLS", style, color: [...rgb, 235], width } },
      showLabels: false
    }
  }));
  var layer = (id, label, credit, minZoom, maxZoom, url) => ({ id, label, credit, minZoom, maxZoom, url });
  var bases = [
    layer(
      "esri-imagery",
      "Satellite",
      "Imagery © Esri, Maxar, Earthstar Geographics",
      0,
      19,
      tiles(ESRI + "World_Imagery")
    ),
    layer(
      "esri-topo",
      "World topo",
      "© Esri and its data providers",
      0,
      19,
      tiles(ESRI + "World_Topo_Map")
    ),
    layer("qld-topo", "QLD topo", QLD_CREDIT, 0, 16, tiles(QLD + "Basemaps/QldMap_Topo")),
    layer("qld-relief", "QLD relief", QLD_CREDIT, 0, 16, tiles(QLD + "Basemaps/QldMap_Relief"))
  ];
  var overlays = [
    layer(
      "qld-parks",
      "QLD parks and forests",
      "QPWS © State of Queensland (DETSI)",
      9,
      19,
      drawn("Environment/ParksTerrestrialProtectedAreas", "&layers=show:10,5,6,7,8,9")
    ),
    layer(
      "qld-cadastre",
      "QLD property boundaries",
      QLD_CREDIT,
      13,
      21,
      drawn("PlanningCadastre/LandParcelPropertyFramework", "&layers=show:1")
    ),
    layer(
      "qld-roads",
      "QLD roads",
      QLD_CREDIT,
      0,
      19,
      drawn("Transportation/RoadsAndTracks", "&dpi=192" + dynamicLayers(ROADS))
    ),
    layer(
      "qld-tracks",
      "QLD tracks",
      "Tracks © State of Queensland (Resources)",
      12,
      19,
      drawn("Transportation/RoadsAndTracks", dynamicLayers(TRACKS))
    ),
    layer(
      "esri-roads",
      "World roads",
      ESRI_REF_CREDIT,
      0,
      18,
      tiles(ESRI + "Reference/World_Transportation")
    ),
    layer(
      "esri-places",
      "World place names",
      ESRI_REF_CREDIT,
      0,
      17,
      tiles(ESRI + "Reference/World_Boundaries_and_Places")
    ),
    layer("qld-labels", "QLD labels", QLD_CREDIT, 0, 19, tiles(QLD + "Basemaps/QldImageryLabel"))
  ];

  // src/garmin/grid.js
  function coordinates(src) {
    let url;
    try {
      url = new URL(src);
    } catch {
      return null;
    }
    if (url.protocol !== "https:") return null;
    const q = url.searchParams;
    let xyz;
    if (url.hostname === "maps.googleapis.com" && url.pathname === "/maps/vt") {
      xyz = q.get("pb")?.match(/!1i(\d+)!2i(\d+)!3i(\d+)(?:!|$)/)?.slice(1);
    }
    if (!xyz && ["z", "x", "y"].every((k) => /^\d+$/.test(q.get(k))))
      xyz = ["z", "x", "y"].map((k) => q.get(k));
    if (!xyz) {
      xyz = url.pathname.match(/\/(\d+)\/(\d+)\/(\d+)(?:\.(?:png|jpg|webp))?$/i)?.slice(1);
      if (xyz && /\/MapServer\/tile\//i.test(url.pathname)) [xyz[1], xyz[2]] = [xyz[2], xyz[1]];
    }
    if (!xyz) return null;
    const [z, x, y] = xyz.map(Number);
    return z <= 24 && x < 2 ** z && y < 2 ** z ? { z, x, y } : null;
  }
  function parentTile({ z, x, y }, maxZoom) {
    const scale = 2 ** Math.max(0, z - maxZoom);
    const size = 256 / scale;
    return {
      tile: { z: Math.min(z, maxZoom), x: Math.floor(x / scale), y: Math.floor(y / scale) },
      crop: [x % scale * size, y % scale * size, size, size]
    };
  }
  function visibleGrid(pane) {
    const view = pane.closest(".leaflet-container")?.getBoundingClientRect();
    if (!pane.isConnected || !view?.width || !view.height) return [];
    const base = pane.querySelector(":scope > .leaflet-layer");
    const grid = [];
    for (const el of base?.querySelectorAll(".leaflet-tile-container > .leaflet-tile") || []) {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.right <= view.left || rect.left >= view.right || rect.bottom <= view.top || rect.top >= view.bottom) continue;
      const img = el.matches("img") ? el : el.querySelector("img");
      const coords = coordinates(img?.src);
      if (!coords) continue;
      const dx = (view.left + view.width / 2 - rect.left) / rect.width;
      const dy = (view.top + view.height / 2 - rect.top) / rect.height;
      const n = 2 ** coords.z;
      grid.push({
        el,
        coords,
        distance: Math.hypot(dx - 0.5, dy - 0.5),
        lng: (coords.x + dx) / n * 360 - 180,
        lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * (coords.y + dy) / n))) * 180 / Math.PI
      });
    }
    return grid.sort((a, b) => a.distance - b.distance);
  }

  // src/lidar/analysis.js
  var TRACK_STEP = Object.freeze({ min: 0.45, max: 1.6 });
  var TRACK_LIMITS = Object.freeze({
    minSlope: Math.tan(12 * Math.PI / 180),
    // hillside, else untestable
    maxSlope: Math.tan(50 * Math.PI / 180),
    maxBedRatio: 0.5,
    // bed cross slope / gentler bank
    minBreak: 0.16,
    // bank slope minus bed slope
    maxGrade: 0.25,
    // climb along the line
    maxDish: 0.3,
    // rise of both ends above the middle: a gully
    lineHalf: 6,
    // sideways support, each way
    lineShare: 0.7,
    // share of that line which must be bench
    minLength: 25,
    minEdgeLength: 10,
    // piece running off the analysed area
    maxMeanWidth: 5
  });
  var ANGLES = [-30, -20, -10, 0, 10, 20, 30].map((a) => [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)]);
  function planeGradient(h, n, r) {
    const size = n * n;
    const sum = new Float32Array(size), ramp = new Float32Array(size);
    const gx = new Float32Array(size).fill(NaN), gy = new Float32Array(size).fill(NaN);
    let norm = 0;
    for (let k = -r; k <= r; k++) norm += k * k;
    norm *= 2 * r + 1;
    for (let y = 0; y < n; y++) {
      for (let x = r; x < n - r; x++) {
        const i = y * n + x;
        let a = 0, b = 0;
        for (let k = -r; k <= r; k++) {
          const v = h[i + k];
          a += v;
          b += k * v;
        }
        sum[i] = a;
        ramp[i] = b;
      }
    }
    for (let y = r; y < n - r; y++) {
      for (let x = r; x < n - r; x++) {
        const i = y * n + x;
        let a = 0, b = 0;
        for (let k = -r; k <= r; k++) {
          a += ramp[i + k * n];
          b += k * sum[i + k * n];
        }
        gx[i] = a / norm;
        gy[i] = b / norm;
      }
    }
    return { gx, gy };
  }
  function findBenches(h, n, step) {
    if (!(step >= TRACK_STEP.min && step <= TRACK_STEP.max)) return new Uint8Array(n * n);
    return detect(h, n, step, TRACK_LIMITS, ANGLES);
  }
  function detectorScript() {
    return `${[planeGradient, heightAt, isBed, detect].join("\n")}
		const limits = ${JSON.stringify(TRACK_LIMITS)}, angles = ${JSON.stringify(ANGLES)};
		self.onmessage = ({data}) => {
			const mask = ${detect.name}(data.h, data.n, data.step, limits, angles);
			self.postMessage(mask, [mask.buffer]);
		};`;
  }
  function heightAt(h, n, x, y) {
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * n + x0;
    return (h[i] * (1 - fx) + h[i + 1] * fx) * (1 - fy) + (h[i + n] * (1 - fx) + h[i + n + 1] * fx) * fy;
  }
  function isBed(h, n, x, y, gx, gy, step, L) {
    const slope = Math.hypot(gx, gy) / step;
    if (!(slope >= L.minSlope && slope <= L.maxSlope)) return false;
    const dx = -gx / (slope * step), dy = -gy / (slope * step);
    const halfBed = 0.95;
    const inner = halfBed / step, near = 1.8 / step, far = 4.5 / step;
    const across = (heightAt(h, n, x - dx * inner, y - dy * inner) - heightAt(h, n, x + dx * inner, y + dy * inner)) / (2 * halfBed);
    if (Math.abs(across) > slope * L.maxBedRatio) return false;
    const bank = (far - near) * step;
    const up = (heightAt(h, n, x - dx * far, y - dy * far) - heightAt(h, n, x - dx * near, y - dy * near)) / bank;
    const down = (heightAt(h, n, x + dx * near, y + dy * near) - heightAt(h, n, x + dx * far, y + dy * far)) / bank;
    const side = Math.min(up, down);
    if (!(Math.abs(across) <= side * L.maxBedRatio && side - Math.abs(across) >= L.minBreak)) return false;
    const outer = Math.min(11 / step, 14);
    if (x < outer || y < outer || x + outer >= n - 1 || y + outer >= n - 1) return false;
    const background = (heightAt(h, n, x - dx * outer, y - dy * outer) - heightAt(h, n, x + dx * outer, y + dy * outer)) / (2 * outer * step);
    return (up + down) / 2 > background + 0.07;
  }
  function detect(h, n, step, L, angles) {
    const out = new Uint8Array(n * n);
    const r = Math.min(Math.round(7 / step), 12);
    const { gx, gy } = planeGradient(h, n, r);
    const bed = new Uint8Array(n * n);
    for (let y = r; y < n - r; y++) {
      for (let x = r; x < n - r; x++) {
        const i = y * n + x;
        if (isBed(h, n, x, y, gx[i], gy[i], step, L)) bed[i] = 1;
      }
    }
    const steps = Math.max(3, Math.round(L.lineHalf / step));
    const reach = Math.min(steps, Math.round(5 / step));
    const line = new Uint8Array(n * n);
    for (let y = r; y < n - r; y++) {
      for (let x = r; x < n - r; x++) {
        const i = y * n + x;
        if (!bed[i]) continue;
        const g = Math.hypot(gx[i], gy[i]);
        const cx = -gy[i] / g, cy = gx[i] / g;
        for (const [c, s] of angles) {
          const tx = cx * c - cy * s, ty = cx * s + cy * c;
          let hit = 1, seen = 1, left = 0, right = 0;
          for (let k = 1; k <= steps; k++) {
            for (const way of [-k, k]) {
              const px = Math.round(x + tx * way), py = Math.round(y + ty * way);
              if (px < r || py < r || px >= n - r || py >= n - r) continue;
              seen++;
              if (bed[py * n + px]) {
                hit++;
                if (way < 0) left++;
                else right++;
              }
            }
          }
          if (hit < seen * L.lineShare || seen < steps || left < 2 && right < 2) continue;
          const ax = x - tx * reach, ay = y - ty * reach, bx = x + tx * reach, by = y + ty * reach;
          if (Math.min(ax, ay, bx, by) < 0 || Math.max(ax, ay, bx, by) >= n - 1) continue;
          const a = heightAt(h, n, ax, ay), b = heightAt(h, n, bx, by);
          if (!Number.isFinite(a + b)) continue;
          if (Math.abs(b - a) > L.maxGrade * 2 * reach * step) continue;
          if ((a + b) / 2 - h[i] > L.maxDish) continue;
          line[i] = 1;
          break;
        }
      }
    }
    const stack = new Int32Array(n * n), done = new Uint8Array(n * n);
    for (let start = 0; start < line.length; start++) {
      if (!line[start] || done[start]) continue;
      let count = 1, read = 0, edge = false, sx = 0, sy = 0;
      stack[0] = start;
      done[start] = 1;
      while (read < count) {
        const i = stack[read++], x = i % n, y = (i - x) / n;
        sx += x;
        sy += y;
        if (x <= r + 1 || y <= r + 1 || x >= n - r - 2 || y >= n - r - 2) edge = true;
        for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
          const j = i + v * n + u;
          if (line[j] && !done[j]) {
            done[j] = 1;
            stack[count++] = j;
          }
        }
      }
      const farthest = (x0, y0) => {
        let best = -1, pick = 0;
        for (let k = 0; k < count; k++) {
          const x = stack[k] % n, y = (stack[k] - x) / n, d = (x - x0) ** 2 + (y - y0) ** 2;
          if (d > best) {
            best = d;
            pick = k;
          }
        }
        return [stack[pick] % n, Math.floor(stack[pick] / n), Math.sqrt(best)];
      };
      const end = farthest(sx / count, sy / count);
      const length = (farthest(end[0], end[1])[2] + 1) * step;
      if (length < (edge ? L.minEdgeLength : L.minLength) || count * step * step > length * L.maxMeanWidth) continue;
      for (let k = 0; k < count; k++) out[stack[k]] = 1;
    }
    return out;
  }

  // src/lidar/relief.js
  var SIZE = 256;
  var PAD = 16;
  var VERTS = SIZE + 1;
  var RAD = Math.PI / 180;
  var TRACK_COLOUR = Object.freeze([255, 0, 200]);
  function hasGround({ heights, width }) {
    for (let y = PAD; y < PAD + SIZE; y++) {
      for (let x = PAD; x < PAD + SIZE; x++) if (Number.isFinite(heights[y * width + x])) return true;
    }
    return false;
  }
  function soften(h, n, passes) {
    let src = h;
    for (let p = 0; p < passes; p++) {
      const dst = new Float32Array(src);
      for (let y = 1; y < n - 1; y++) {
        for (let x = 1, i = y * n + 1; x < n - 1; x++, i++) {
          const v = (4 * src[i] + 2 * (src[i - 1] + src[i + 1] + src[i - n] + src[i + n]) + src[i - n - 1] + src[i - n + 1] + src[i + n - 1] + src[i + n + 1]) / 16;
          if (v === v) dst[i] = v;
        }
      }
      src = dst;
    }
    return src;
  }
  function boxSum(src, n, r) {
    const rows = new Float64Array(n * n), out = new Float64Array(n * n), totals = new Float64Array(n);
    for (let o = 0; o < rows.length; o += n) {
      let total = 0;
      for (let k = 0; k < r; k++) total += src[o + k];
      for (let k = 0; k < n; k++) {
        if (k + r < n) total += src[o + k + r];
        if (k - r - 1 >= 0) total -= src[o + k - r - 1];
        rows[o + k] = total;
      }
    }
    for (let y = 0; y < r; y++) for (let x = 0, i = y * n; x < n; x++, i++) totals[x] += rows[i];
    for (let y = 0; y < n; y++) {
      const o = y * n, add = y + r < n ? o + r * n : -1, drop = y - r - 1 >= 0 ? o - (r + 1) * n : -1;
      for (let x = 0; x < n; x++) {
        let total = totals[x];
        if (add >= 0) total += rows[add + x];
        if (drop >= 0) total -= rows[drop + x];
        out[o + x] = totals[x] = total;
      }
    }
    return out;
  }
  function localRelief(h, n, radius) {
    let sum = new Float64Array(n * n), weight = null, base = 0;
    for (let i = 0; i < h.length; i++) if (h[i] === h[i]) {
      base = h[i];
      break;
    }
    for (let i = 0; i < h.length; i++) {
      if (h[i] === h[i]) sum[i] = h[i] - base;
      else weight ?? (weight = new Float64Array(n * n));
    }
    if (weight) {
      for (let i = 0; i < h.length; i++) if (h[i] === h[i]) weight[i] = 1;
    }
    const a = Math.ceil(radius / 2), b = radius - a;
    for (const r of [a, b]) {
      sum = boxSum(sum, n, r);
      if (weight) weight = boxSum(weight, n, r);
    }
    const full = ((2 * a + 1) * (2 * b + 1)) ** 2;
    const out = new Float32Array(VERTS * VERTS);
    for (let y = 0, v = 0; y < VERTS; y++) {
      for (let x = 0, i = (y + PAD) * n + PAD; x < VERTS; x++, i++, v++) {
        out[v] = h[i] - base - sum[i] / (weight ? weight[i] : full);
      }
    }
    return out;
  }
  function benchMarks(benches, n) {
    const out = new Uint8Array(VERTS * VERTS);
    let any = 0;
    for (let y = 0, v = 0; y < VERTS; y++) {
      for (let x = 0, i = (y + PAD) * n + PAD; x < VERTS; x++, i++, v++) {
        any |= out[v] = benches[i] | benches[i - 1] | benches[i + 1] | benches[i - n] | benches[i + n];
      }
    }
    return any ? out : null;
  }
  var grounds = /* @__PURE__ */ new WeakMap();
  var slots = Array.from({ length: globalThis.navigator?.hardwareConcurrency >= 4 ? 2 : 1 }, () => ({}));
  var waiting = [];
  var unavailable = false;
  function stopWorker(slot) {
    slot.worker?.terminate();
    slot.worker = null;
  }
  async function analyse(slot, ground, n, step) {
    clearTimeout(slot.idle);
    let timeout;
    try {
      if (!slot.worker) {
        const url = URL.createObjectURL(new Blob([detectorScript()], { type: "text/javascript" }));
        try {
          slot.worker = new Worker(url, { name: "Lost Tracks" });
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      const { worker } = slot;
      const mask = await new Promise((resolve, reject) => {
        timeout = setTimeout(reject, 1e4);
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = worker.onmessageerror = reject;
        worker.postMessage({ h: ground.h, n, step });
      });
      ground.marks = benchMarks(mask, n);
      slot.idle = setTimeout(stopWorker, 15e3, slot);
    } catch {
      stopWorker(slot);
      unavailable = true;
    } finally {
      clearTimeout(timeout);
    }
  }
  async function drain(slot) {
    slot.busy = true;
    while (waiting.length) {
      const job = waiting.shift();
      const { ground, width, step } = job;
      if (!unavailable && job.waiters.some((w) => !w.signal.aborted) && ground.marks === void 0)
        await analyse(slot, ground, width, step);
      ground.job = null;
      for (const waiter of job.waiters.slice()) waiter.settle();
    }
    slot.busy = false;
  }
  function canAnalyse(step) {
    return step >= TRACK_STEP.min && step <= TRACK_STEP.max;
  }
  function showTracks(settings, resources, step) {
    return settings.tracks && canAnalyse(step) && (!settings.hideRoads || resources?.roads?.data);
  }
  function waitForJob(job, signal) {
    return new Promise((resolve) => {
      const waiter = { signal, settle: null, done: false };
      waiter.settle = () => {
        if (waiter.done) return;
        waiter.done = true;
        signal.removeEventListener("abort", waiter.settle);
        const at = job.waiters.indexOf(waiter);
        if (at >= 0) job.waiters.splice(at, 1);
        resolve();
      };
      job.waiters.push(waiter);
      if (signal.aborted) waiter.settle();
      else signal.addEventListener("abort", waiter.settle, { once: true });
    });
  }
  function prepareTracks({ heights, width, step }, signal) {
    if (unavailable || signal.aborted || !canAnalyse(step)) return;
    const ground = groundOf(heights, width, step);
    if (ground.marks !== void 0) return;
    if (ground.job) return waitForJob(ground.job, signal);
    const job = ground.job = { ground, width, step, waiters: [] };
    const promise = waitForJob(job, signal);
    waiting.push(job);
    queueMicrotask(() => {
      const slot = slots.find((s) => !s.busy);
      if (slot && waiting.length) drain(slot);
    });
    return promise;
  }
  function groundOf(heights, n, step) {
    let ground = grounds.get(heights);
    if (ground?.step !== step) {
      ground = {
        step,
        h: soften(heights, n, step < 0.2 ? 6 : step < 0.35 ? 3 : step < 0.75 ? 1 : 0),
        relief: void 0,
        marks: void 0,
        slopes: void 0
        // made when first drawn
      };
      grounds.set(heights, ground);
    }
    return ground;
  }
  var SLOPE_STOPS = [[0, 255, 255, 255], [10, 255, 243, 178], [20, 254, 196, 79], [32, 204, 92, 20], [50, 92, 36, 8], [90, 40, 14, 4]];
  var SLOPE_LUT = (() => {
    const lut = new Uint8Array(91 * 3);
    for (let d = 0; d <= 90; d++) {
      let k = 1;
      while (SLOPE_STOPS[k][0] < d) k++;
      const a = SLOPE_STOPS[k - 1], b = SLOPE_STOPS[k], t = (d - a[0]) / (b[0] - a[0]);
      for (let c = 0; c < 3; c++) lut[d * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * t;
    }
    return lut;
  })();
  function slopeDegrees(gx, gy) {
    const s = Math.atan(Math.sqrt(gx * gx + gy * gy)) / RAD;
    return Math.abs(s - Math.floor(s) - 0.5) > 1e-9 ? Math.round(s) : Math.round(Math.atan(Math.hypot(gx, gy)) / RAD);
  }
  function gapRise(p, e, q) {
    return p === p ? q === q ? q - p : 2 * (e - p) : q === q ? 2 * (q - e) : 0;
  }
  var finite = (v, fallback) => v != null && Number.isFinite(+v) ? +v : fallback;
  function renderTerrain({ heights, width, step }, settings = {}, mesh = false, resources = {}) {
    if (width !== SIZE + 2 * PAD || heights?.length !== width * width || !(step > 0)) {
      throw new RangeError("renderTerrain needs 288x288 heights and a positive step");
    }
    const size = mesh ? VERTS : SIZE;
    const n = width, out = new Uint8ClampedArray(size * size * 4);
    const { mode = "shade" } = settings;
    const azimuth = finite(settings.azimuth, 315) * RAD;
    const altitude = Math.min(90, Math.max(0, finite(settings.altitude, 35))) * RAD;
    const lift = Math.max(0, finite(settings.exaggeration, 1));
    const ground = groundOf(heights, n, step), { h } = ground;
    const relief = mode === "relief" ? ground.relief ?? (ground.relief = localRelief(h, n, Math.min(PAD - 1, Math.max(2, Math.round(10 / step))))) : null;
    const reliefScale = lift / Math.max(1, step / 2);
    const roads = resources?.roads?.data;
    const photo = resources?.photo?.data;
    const reference = resources?.reference?.data?.heights;
    const mix = (settings.blend ?? 65) / 100;
    let marks = null;
    if (showTracks(settings, resources, step)) {
      if (ground.marks === void 0) ground.marks = benchMarks(findBenches(h, n, step), n);
      marks = ground.marks;
    }
    const slopes = mode === "slope" ? ground.slopes ?? (ground.slopes = new Uint8Array(VERTS * VERTS)) : null;
    const [[lx, ly, lz], [mx, my, mz], [nx, ny, nz]] = [[0, relief ? 0.5 : 1], [-60, 0.25], [60, 0.25]].map(([turn, share2]) => [
      Math.sin(azimuth + turn * RAD) * Math.cos(altitude) * share2,
      -Math.cos(azimuth + turn * RAD) * Math.cos(altitude) * share2,
      // y runs south
      Math.sin(altitude) * share2
    ]);
    const div = 1 / (8 * step);
    for (let y = 0, o = 0; y < size; y++) {
      for (let x = 0, i = (y + PAD) * n + PAD, vertex = y * VERTS; x < size; x++, i++, vertex++, o += 4) {
        const e = h[i];
        if (e !== e) continue;
        if (marks && marks[vertex] && !roads?.[vertex]) {
          out[o] = TRACK_COLOUR[0];
          out[o + 1] = TRACK_COLOUR[1];
          out[o + 2] = TRACK_COLOUR[2];
          out[o + 3] = 255;
          continue;
        }
        const a = h[i - n - 1], b = h[i - n], c = h[i - n + 1], d = h[i - 1], f = h[i + 1];
        const g = h[i + n - 1], k = h[i + n], l = h[i + n + 1];
        let gx = c + 2 * f + l - a - 2 * d - g, gy = g + 2 * k + l - a - 2 * b - c;
        if (gx !== gx || gy !== gy) {
          gx = 4 * gapRise(d, e, f);
          gy = 4 * gapRise(b, e, k);
        }
        gx *= div;
        gy *= div;
        let red, green, blue;
        if (slopes) {
          const s = ((slopes[vertex] || (slopes[vertex] = slopeDegrees(gx, gy) + 1)) - 1) * 3;
          red = SLOPE_LUT[s];
          green = SLOPE_LUT[s + 1];
          blue = SLOPE_LUT[s + 2];
        } else {
          const ex = gx * lift, ey = gy * lift, len = 1 / Math.sqrt(1 + ex * ex + ey * ey);
          let light = Math.max(0, lz - ex * lx - ey * ly);
          if (relief) light = light + Math.max(0, mz - ex * mx - ey * my) + Math.max(0, nz - ex * nx - ey * ny);
          light = Math.min(1, light * len);
          if (relief) {
            const t = Math.max(-1, Math.min(1, relief[vertex] * reliefScale)), s = Math.sqrt(Math.abs(t));
            const tone = 70 + 185 * Math.min(1, light * 1.25);
            red = tone * (t < 0 ? 1 - 0.75 * s : 1);
            green = tone * (1 - (t < 0 ? 0.4 : 0.45) * s);
            blue = tone * (t < 0 ? 1 : 1 - 0.85 * s);
          } else red = green = blue = 255 * light;
        }
        if (photo) {
          const j = vertex * 4, alpha = mix * photo[j + 3] / 255;
          red += (photo[j] - red) * alpha;
          green += (photo[j + 1] - green) * alpha;
          blue += (photo[j + 2] - blue) * alpha;
        } else if (reference && Number.isFinite(reference[i])) {
          const difference = heights[i] - reference[i];
          const strength = mix * Math.min(1, Math.max(0, Math.abs(difference) - 0.25) / 1.75);
          red += ((difference > 0 ? 245 : 15) - red) * strength;
          green += (125 - green) * strength;
          blue += ((difference > 0 ? 20 : 240) - blue) * strength;
        }
        out[o] = red;
        out[o + 1] = green;
        out[o + 2] = blue;
        out[o + 3] = 255;
      }
    }
    return out;
  }

  // src/garmin/tiles.js
  var lidar = {
    id: "lidar",
    label: "QLD LiDAR",
    minZoom: 12,
    maxZoom: TERRAIN_ZOOM,
    credit: "State of Queensland (CC BY-NC)"
  };
  var rasters = requestQueue({
    name: "Map tile",
    limit: 5,
    timeout: 2e4,
    abortError: () => new DOMException("Cancelled", "AbortError")
  });
  async function raster(layer2, tile, signal) {
    const url = new URL(layer2.url(tile));
    const bytes = await rasters.get(url.origin + url.pathname, url.searchParams, (r) => r.response, signal, "arraybuffer");
    const image = await createImageBitmap(new Blob([bytes]));
    if (image.width !== 256 || image.height !== 256) {
      image.close();
      throw new Error("Unexpected tile dimensions");
    }
    return image;
  }
  async function terrain(source, tile, settings, signal) {
    const { minLon, minLat, maxLon, maxLat } = tileToBBox4326(tile.z, tile.x, tile.y);
    const [west, south, east, north] = TERRAIN_BOUNDS;
    if (maxLon < west || minLon > east || maxLat < south || minLat > north) return null;
    const data = await source.load(tile, settings.survey, signal);
    if (signal.aborted || !hasGround(data)) return null;
    if (settings.tracks) await prepareTracks(data, signal);
    if (signal.aborted) return null;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    canvas.getContext("2d").putImageData(new ImageData(renderTerrain(data, settings), 256, 256), 0, 0);
    return canvas;
  }
  function makeTiles(pane, report) {
    const source = createTerrainSource();
    const jobs = /* @__PURE__ */ new Map();
    let layers = [], settings, frame, grid = [];
    function status() {
      const states = [...jobs.values()].map((j) => j.state);
      const zoom = grid[0]?.coords.z;
      const min = Math.max(...layers.map((l) => l.minZoom));
      let note = "";
      if (layers.length && !grid.length) note = "No map tiles found. Try Garmin’s Google map.";
      else if (states.includes("error")) note = "Some tiles didn’t load.";
      else if (zoom < min) note = `Zoom in to level ${min} to see all selected layers.`;
      else if (states.includes("loading")) note = "Loading tiles…";
      else if (states.includes("gap")) note = "No survey heights in parts of this view.";
      else if (layers.includes(lidar) && settings.tracks && zoom < TERRAIN_ZOOM)
        note = `Zoom in to level ${TERRAIN_ZOOM} for Lost Tracks.`;
      report(note, states.includes("error"));
    }
    function paint(job) {
      for (const [canvas, crop] of job.targets) {
        if (!job.image || !canvas.isConnected) continue;
        canvas.getContext("2d").drawImage(job.image, ...crop, 0, 0, 256, 256);
      }
      job.targets.clear();
    }
    async function start(job, layer2, tile) {
      const signal = job.controller.signal;
      try {
        const image = await (layer2 === lidar ? terrain(source, tile, settings, signal) : raster(layer2, tile, signal));
        if (signal.aborted) {
          image?.close?.();
          return;
        }
        job.image = image;
        job.state = image ? "ready" : "gap";
        paint(job);
      } catch {
        if (signal.aborted) return;
        job.state = "error";
      }
      status();
    }
    function discard(job) {
      job.controller.abort();
      job.image?.close?.();
      for (const canvas of job.canvases.values()) canvas.remove();
    }
    function sync() {
      frame = null;
      grid = layers.length ? visibleGrid(pane) : [];
      const needed = /* @__PURE__ */ new Map();
      for (const { el, coords } of grid) layers.forEach((layer2, index) => {
        if (coords.z < layer2.minZoom) return;
        const { tile, crop } = parentTile(coords, layer2.maxZoom);
        const key = `${layer2.id}/${tile.z}/${tile.x}/${tile.y}` + (layer2 === lidar ? JSON.stringify(settings) : "");
        if (!needed.has(key)) needed.set(key, { layer: layer2, index, tile, rows: /* @__PURE__ */ new Map() });
        needed.get(key).rows.set(el, crop);
      });
      for (const [key, job] of jobs) {
        if (needed.has(key)) continue;
        discard(job);
        jobs.delete(key);
      }
      for (const [key, { layer: layer2, index, tile, rows }] of needed) {
        let job = jobs.get(key);
        if (!job) {
          job = { controller: new AbortController(), canvases: /* @__PURE__ */ new Map(), targets: /* @__PURE__ */ new Map(), state: "loading" };
          jobs.set(key, job);
          start(job, layer2, tile);
        }
        for (const [el, canvas] of job.canvases) {
          if (rows.has(el)) continue;
          canvas.remove();
          job.targets.delete(canvas);
          job.canvases.delete(el);
        }
        for (const [el, crop] of rows) {
          let canvas = job.canvases.get(el);
          if (!canvas) {
            canvas = document.createElement("canvas");
            canvas.className = "gc-custom-tile";
            canvas.width = canvas.height = 256;
            canvas.setAttribute("aria-hidden", "true");
            canvas.style.cssText = "position:absolute;pointer-events:none;left:0;top:0;max-width:none";
            job.canvases.set(el, canvas);
          }
          const style = el.style;
          Object.assign(canvas.style, {
            width: style.width,
            height: style.height,
            transform: style.transform,
            left: style.left || "0px",
            top: style.top || "0px",
            zIndex: String(index + 1),
            opacity: layer2.id === "qld-parks" ? "0.5" : "1"
          });
          if (canvas.parentNode !== el.parentNode) el.parentNode.append(canvas);
          const area = crop.join(",");
          if (canvas.dataset.area !== area) {
            canvas.dataset.area = area;
            job.targets.set(canvas, crop);
          }
        }
        if (job.image) paint(job);
      }
      status();
    }
    const schedule = () => {
      if (layers.length) frame ?? (frame = requestAnimationFrame(sync));
    };
    const changes = new MutationObserver((records) => {
      if (records.some((r) => !r.target.matches(".gc-custom-tile"))) schedule();
    });
    changes.observe(pane, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "style"] });
    changes.observe(pane.parentElement, { attributes: true, attributeFilter: ["style"] });
    const resize = new ResizeObserver(schedule);
    resize.observe(pane.closest(".leaflet-container"));
    return {
      update(selected, options) {
        layers = selected;
        settings = options;
        cancelAnimationFrame(frame);
        sync();
      },
      retry() {
        for (const [key, job] of jobs) if (job.state === "error") {
          discard(job);
          jobs.delete(key);
        }
        schedule();
      },
      destroy() {
        changes.disconnect();
        resize.disconnect();
        cancelAnimationFrame(frame);
        for (const job of jobs.values()) discard(job);
        jobs.clear();
        source.clear();
      }
    };
  }

  // src/garmin/main.js
  function mount(pane) {
    const map = pane.closest(".leaflet-container");
    const host = document.createElement("div");
    host.className = "gc-course-layers";
    const remove = mountMapBar({ getContainer: () => map }, host);
    const credit = document.createElement("div");
    credit.style.cssText = "position:absolute;bottom:0;left:0;z-index:800;max-width:60%;background:#fffe;color:#162b38;font:11px/1.25 system-ui,sans-serif;pointer-events:none";
    map.append(credit);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
		<style>
			:host { display:flex; flex-direction:column; min-height:0; color:#162b38; font:15px/1.35 system-ui,sans-serif; cursor:default; }
			[hidden] { display:none!important }
			* { box-sizing:border-box }
			button,select { font:inherit; color:#074e7b; min-height:44px; cursor:pointer; background:white; border:1px solid #99b4c3; border-radius:5px }
			button { padding:0 12px; font-weight:600 }
			#toggle { display:flex; align-items:center; justify-content:center; gap:9px; border:0; background:transparent }
			#toggle[aria-expanded=true] { border-bottom:1px solid #cbdae0; justify-content:space-between; border-radius:0 }
			#toggle[aria-expanded=true] svg { transform:rotate(180deg) }
			#panel { width:310px; max-width:100%; min-height:0; padding:0 12px 10px; overflow:auto; overscroll-behavior:contain; touch-action:pan-y }
			label, strong { display:block; font-weight:600; margin:10px 0 5px }
			select { width:100%; padding:0 6px }
			.row { display:flex; gap:10px; align-items:center; min-height:44px; font-weight:400; margin:0; border-top:1px solid #dce4e9; cursor:pointer }
			input { width:20px; height:20px; margin:0; accent-color:#00669e; flex:none }
			#terrain button, #reset { margin-top:8px; width:100% }
			p { margin:6px 0; font-size:14px }
			:focus-visible { outline:2px solid #00669e; outline-offset:-3px }
		</style>
		<button type="button" id="toggle" aria-expanded="false" aria-controls="panel">
			<span>Layers</span>
			<svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true"><path d="M1 1l7 7 7-7" fill="none" stroke="currentColor" stroke-width="2"/></svg>
		</button>
		<div id="panel" hidden>
			<label for="base">Base map</label>
			<select id="base"><option value="">Garmin</option></select>
			<p id="status" role="status"></p>
			<button type="button" id="retry" hidden>Retry tiles</button>
			<div id="terrain" hidden>
				<label for="survey">Survey</label>
				<select id="survey"><option value="latest">Latest available terrain</option></select>
				<p>Latest can include coarser heights where LiDAR is missing.</p>
				<button type="button" id="find">Find surveys at map centre</button>
				<p id="lookup" role="status"></p>
				<label for="mode">Terrain view</label>
				<select id="mode"><option value="shade">Hillshade</option><option value="relief">Local relief</option><option value="slope">Slope</option></select>
				<label class="row"><input type="checkbox" id="tracks">Lost Tracks</label>
				<p>Pink marks show possible benches in the terrain. They don’t confirm a path or right of access.</p>
			</div>
			<strong>Overlays</strong>
			<div id="overlays"></div>
			<button type="button" id="reset">Restore Garmin map</button>
		</div>`;
    const get = (id) => root.getElementById(id);
    const base = get("base"), survey = get("survey"), toggle = get("toggle"), panel = get("panel");
    const choices = [...bases, lidar];
    for (const layer2 of choices) base.add(new Option(layer2.label, layer2.id));
    const checks = overlays.map((layer2) => {
      const label = document.createElement("label");
      label.className = "row";
      const box = document.createElement("input");
      box.type = "checkbox";
      label.append(box, layer2.label);
      get("overlays").append(label);
      return box;
    });
    const tiles2 = makeTiles(pane, (note, failed) => {
      get("status").textContent = note;
      get("retry").hidden = !failed;
      toggle.querySelector("span").textContent = panel.hidden ? failed ? "Layers: retry" : "Layers" : "Close layers";
    });
    let lookup;
    function cancelLookup() {
      lookup?.abort();
      get("find").disabled = false;
      get("lookup").textContent = "";
    }
    function update() {
      const selected = choices.filter((l) => l.id === base.value);
      get("terrain").hidden = !selected.includes(lidar);
      if (get("terrain").hidden) cancelLookup();
      selected.push(...overlays.filter((_, i) => checks[i].checked));
      const credits = [...new Set(selected.map((l) => l.credit))];
      if (selected.includes(lidar) && get("tracks").checked) credits.unshift("Pink: possible benches only");
      credit.textContent = credits.join(" · ");
      tiles2.update(selected, { survey: survey.value, mode: get("mode").value, tracks: get("tracks").checked });
    }
    function open(show) {
      panel.hidden = !show;
      host.style.width = show ? "310px" : "auto";
      toggle.setAttribute("aria-expanded", String(show));
      toggle.querySelector("span").textContent = show ? "Close layers" : get("retry").hidden ? "Layers" : "Layers: retry";
      if (show) {
        panel.scrollTop = 0;
        if (map.clientWidth < 1024) map.dispatchEvent(new CustomEvent("dw:panel-opened", { bubbles: true }));
      } else toggle.focus({ preventScroll: true });
    }
    toggle.onclick = () => open(panel.hidden);
    get("retry").onclick = tiles2.retry;
    get("reset").onclick = () => {
      base.value = "";
      for (const box of checks) box.checked = false;
      survey.value = "latest";
      get("tracks").checked = false;
      get("mode").value = "shade";
      update();
      open(false);
    };
    get("find").onclick = async () => {
      const point = visibleGrid(pane)[0], message = get("lookup");
      if (!point) {
        message.textContent = "Wait for the map to load and try again.";
        return;
      }
      cancelLookup();
      lookup = new AbortController();
      const { signal } = lookup;
      get("find").disabled = true;
      message.textContent = "Looking for surveys…";
      try {
        const nearby = await surveysAt(point.lat, point.lng, signal);
        if (signal.aborted) return;
        const pinned = survey.selectedOptions[0];
        survey.replaceChildren(survey.options[0]);
        if (pinned.value !== "latest") survey.add(pinned);
        for (const { label, id } of nearby) if (id !== pinned.value) survey.add(new Option(label, id));
        survey.value = pinned.value;
        message.textContent = nearby.length ? "Choose a survey above." : "No named surveys at that point.";
      } catch {
        if (!signal.aborted) message.textContent = "Couldn’t load surveys. Try again.";
      } finally {
        if (!signal.aborted) get("find").disabled = false;
      }
    };
    panel.addEventListener("change", update);
    host.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !panel.hidden) open(false);
      e.stopPropagation();
    });
    for (const type of ["click", "dblclick", "contextmenu", "pointerdown", "mousedown", "touchstart", "wheel"])
      host.addEventListener(type, (e) => e.stopPropagation());
    return () => {
      cancelLookup();
      tiles2.destroy();
      credit.remove();
      remove();
    };
  }
  var current;
  var path;
  var dispose;
  function reconcile() {
    const next = /^\/app\/course\/edit\/\d+\/?$/.test(location.pathname) ? document.querySelector(".courseMapMainContainer .leaflet-container .leaflet-tile-pane") : null;
    if (next === current && path === location.pathname) return;
    dispose?.();
    current = next;
    path = location.pathname;
    dispose = next ? mount(next) : null;
  }
  reconcile();
  window.addEventListener("popstate", reconcile);
  setInterval(reconcile, 500);
})();

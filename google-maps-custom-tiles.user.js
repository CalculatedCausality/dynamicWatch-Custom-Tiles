// ==UserScript==
// @name         Google Maps Custom Tiles
// @namespace    https://github.com/CalculatedCausality/dynamicWatch-Custom-Tiles/google-maps
// @version      0.1.0
// @description  Add Queensland imagery, terrain and overlays to Google Maps.
// @match        https://www.google.com/maps*
// @match        https://www.google.com.au/maps*
// @run-at       document-idle
// @noframes
// @grant        GM_xmlhttpRequest
// @connect      spatial-img.information.qld.gov.au
// @connect      spatial-gis.information.qld.gov.au
// @connect      server.arcgisonline.com
// ==/UserScript==
(() => {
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

  // src/ui/map-bar.js
  function mountMapBar(map2, bar) {
    const container = map2.getContainer();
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

  // src/google/view.js
  var degrees = Math.PI / 180;
  function camera(path, height) {
    const match = path.match(/\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(z|m)(?:\/|$)/);
    if (!match || !(height > 0)) return null;
    const lat = Number(match[1]), lng = Number(match[2]), scale = Number(match[3]);
    if (Math.abs(lat) > 85.05112878 || Math.abs(lng) > 180) return null;
    const zoom = match[4] === "z" ? scale : Math.log2(4007501668557849e-8 * Math.cos(lat * degrees) * height / (256 * scale));
    return zoom >= 1 && zoom <= 24 ? { lat, lng, zoom } : null;
  }
  function placements({ lat, lng, zoom }, width, height, layer2) {
    if (zoom < layer2.minZoom) return [];
    const z = Math.min(Math.floor(zoom), layer2.maxZoom);
    const n = 2 ** z, size = 256 * 2 ** (zoom - z);
    const x0 = (lng + 180) / 360 * n - width / (2 * size);
    const y0 = (1 - Math.asinh(Math.tan(lat * degrees)) / Math.PI) / 2 * n - height / (2 * size);
    const result = [];
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(n, y0 + height / size); y++) {
      for (let x = Math.floor(x0); x < x0 + width / size; x++) {
        const left = Math.round((x - x0) * size), top = Math.round((y - y0) * size);
        result.push({
          tile: { z, x: (x % n + n) % n, y },
          left,
          top,
          width: Math.round((x + 1 - x0) * size) - left,
          height: Math.round((y + 1 - y0) * size) - top
        });
      }
    }
    return result;
  }

  // src/google/main.js
  function findMap() {
    for (const canvas of document.querySelectorAll('[role="application"] canvas, #scene canvas')) {
      if (canvas.closest(".custom-google-surface")) continue;
      const map2 = canvas.closest('[role="application"], #scene');
      const rect = canvas.getBoundingClientRect();
      if (map2.clientWidth >= 200 && map2.clientHeight >= 150 && rect.width >= map2.clientWidth / 2 && rect.height >= map2.clientHeight / 2) return map2;
    }
    return null;
  }
  function mount(map2) {
    const source = createTerrainSource();
    const surface = document.createElement("div");
    surface.className = "custom-google-surface";
    surface.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;opacity:.65";
    surface.setAttribute("aria-hidden", "true");
    map2.append(surface);
    const anchor = document.createElement("div");
    anchor.id = "custom-google-layers";
    anchor.style.cssText = "position:fixed;z-index:1001;pointer-events:none";
    document.body.append(anchor);
    const host = document.createElement("div");
    const remove = mountMapBar({ getContainer: () => anchor }, host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
		<style>
			:host { min-height:0; font:15px/1.4 system-ui,sans-serif; color:#172f42; display:flex; flex-direction:column }
			[hidden] {display:none!important}
			* {box-sizing:border-box}
			select,button,input {width:100%; font:inherit; min-height:44px; margin:0; accent-color:#006da8; cursor:pointer}
			select,button {background:white; color:#064f80; padding:0 10px; border:1px solid #96afc1; border-radius:5px}
			button {font-weight:600}
			#toggle {border:none; white-space:nowrap}
			#panel {overflow:auto; overscroll-behavior:contain; touch-action:pan-y; min-height:0; padding:0 12px 12px; border-top:1px solid #cbd8df}
			label {display:block; margin-top:9px; font-weight:600}
			select {margin:4px 0; font-weight:400}
			label.row {display:flex;align-items:center;gap:10px;margin:0;font-weight:400;border-top:1px solid #d4dfe6}
			input[type=checkbox] {width:20px;flex:none}
			p {font-size:14px;margin:6px 0}
			#status {color:#793b00}
			:focus-visible {outline:2px solid #006da8;outline-offset:-2px}
		</style>
		<button id="toggle" aria-controls="panel" aria-expanded="false">Map layers</button>
		<div id="panel" hidden>
			<p id="status" role="status"></p>
			<button id="retry" hidden>Refresh view</button>
			<label>Map image<select id="base"><option value="">Google Maps only</option></select></label>
			<div id="terrain" hidden>
				<label>Survey<select id="survey"><option value="latest">Latest available terrain</option></select></label>
				<p>Latest may use coarser terrain outside LiDAR coverage.</p>
				<button id="find">Find surveys at map centre</button>
				<p id="note" role="status"></p>
				<label>View<select id="mode"><option value="shade">Hillshade</option><option value="relief">Local relief</option><option value="slope">Slope</option></select></label>
				<label class="row"><input type="checkbox" id="tracks">Lost Tracks</label>
				<p>Pink marks show possible benches. Confirm the path and access separately.</p>
			</div>
			<label>Layer opacity <output id="value">65%</output><input id="blend" type="range" min="0" max="100" value="65"></label>
			<strong>Overlays</strong>
			<div id="options"></div>
			<p>Approximate alignment. Use a flat, north-up map. Selected providers receive the area in view.</p>
			<button id="clear">Remove all layers</button>
		</div>`;
    const byId = (id) => root.getElementById(id);
    const base = byId("base"), survey = byId("survey"), panel = byId("panel"), toggle = byId("toggle");
    const choices = [...bases, lidar];
    for (const layer2 of choices) base.add(new Option(layer2.label, layer2.id));
    const boxes = overlays.map((layer2) => {
      const box = document.createElement("input"), label = document.createElement("label");
      box.type = "checkbox";
      label.className = "row";
      label.append(box, layer2.label);
      byId("options").append(label);
      return box;
    });
    const credit = document.createElement("div");
    credit.style.cssText = "position:absolute;bottom:32px;left:8px;max-width:65%;font:11px/1.3 system-ui,sans-serif;background:#fffe;color:#192f40";
    anchor.append(credit);
    let render, lookup, frame, lastView, stalePath, pointer, timer;
    let selected = [];
    const view = () => camera(location.pathname, map2.clientHeight);
    function message(text = "", retry = false) {
      byId("status").textContent = text;
      byId("retry").hidden = !retry;
      toggle.textContent = !panel.hidden ? "Close layers" : retry ? "Layers paused" : "Map layers";
    }
    function clear() {
      render?.abort();
      surface.replaceChildren();
      credit.textContent = "";
      clearTimeout(timer);
    }
    function paint() {
      clear();
      if (!selected.length) return message();
      const current = view();
      if (!current) return message("Open a flat map with a centre and zoom in the address bar.", true);
      if (pointer?.dragged || stalePath === location.pathname) return message("Waiting for the map position to update.", true);
      const width = map2.clientWidth, height = map2.clientHeight;
      if (width * height > 4096 * 2160) return message("Reduce the map window to display layers.", true);
      render = new AbortController();
      const { signal } = render;
      const settings = { survey: survey.value, mode: byId("mode").value, tracks: byId("tracks").checked };
      const credits = /* @__PURE__ */ new Set();
      let pending = 0, failed = false, gap = false, min = 0;
      function report() {
        if (failed) return message("Some tiles didn’t load.", true);
        if (pending) return message("Loading layers…");
        if (min) return message(`Zoom in to level ${min} for all selected layers.`);
        if (gap) return message("No survey heights in parts of this view.");
        if (settings.tracks && selected.includes(lidar) && current.zoom < 17)
          return message("Zoom in to level 17 for Lost Tracks.");
        message();
      }
      for (const layer2 of selected) {
        const cells = placements(current, width, height, layer2);
        if (!cells.length) {
          min = Math.max(min, layer2.minZoom);
          continue;
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.style.cssText = "position:absolute;inset:0;pointer-events:none";
        if (layer2.id === "qld-parks") canvas.style.opacity = ".5";
        surface.append(canvas);
        credits.add(layer2.credit);
        const context = canvas.getContext("2d");
        for (const cell of cells) {
          pending++;
          const load = layer2 === lidar ? terrain(source, cell.tile, settings, signal) : raster(layer2, cell.tile, signal);
          load.then((image) => {
            try {
              if (signal.aborted) return;
              if (!image) {
                gap = true;
                return;
              }
              context.drawImage(image, cell.left, cell.top, cell.width, cell.height);
            } finally {
              image?.close?.();
            }
          }).catch(() => {
            failed = true;
          }).finally(() => {
            if (!signal.aborted && --pending === 0) report();
          });
        }
      }
      if (settings.tracks && selected.includes(lidar)) credits.add("Pink: possible benches only");
      credit.textContent = [...credits].join(" · ");
      report();
    }
    function stopLookup() {
      lookup?.abort();
      byId("find").disabled = false;
      byId("note").textContent = "";
    }
    function update() {
      selected = choices.filter((l) => base.value === l.id).concat(overlays.filter((_, i) => boxes[i].checked));
      byId("terrain").hidden = !selected.includes(lidar);
      if (!selected.includes(lidar)) stopLookup();
      paint();
    }
    function open(show) {
      panel.hidden = !show;
      host.style.width = show ? "310px" : "auto";
      toggle.setAttribute("aria-expanded", String(show));
      message(byId("status").textContent, !byId("retry").hidden);
      if (show) {
        panel.scrollTop = 0;
        if (map2.clientWidth < 1024) map2.dispatchEvent(new CustomEvent("dw:panel-opened", { bubbles: true }));
      } else toggle.focus({ preventScroll: true });
    }
    toggle.onclick = () => open(panel.hidden);
    host.addEventListener("keydown", (e) => {
      if (e.key === "Escape") open(false);
      e.stopPropagation();
    });
    panel.addEventListener("change", (e) => {
      if (e.target !== byId("blend")) update();
    });
    byId("blend").oninput = () => {
      const value = byId("blend").value;
      surface.style.opacity = String(value / 100);
      byId("value").textContent = value + "%";
    };
    byId("clear").onclick = () => {
      for (const box of boxes) box.checked = false;
      base.value = "";
      byId("tracks").checked = false;
      survey.value = "latest";
      byId("blend").value = 65;
      byId("blend").oninput();
      update();
      open(false);
    };
    byId("retry").onclick = () => {
      stalePath = null;
      paint();
    };
    byId("find").onclick = async () => {
      const point = view();
      if (!point || stalePath === location.pathname) return message("Check the map position first.", true);
      stopLookup();
      lookup = new AbortController();
      const { signal } = lookup;
      byId("find").disabled = true;
      byId("note").textContent = "Finding surveys…";
      try {
        const found = await surveysAt(point.lat, point.lng, signal);
        if (signal.aborted) return;
        const pin = survey.selectedOptions[0];
        survey.replaceChildren(survey.options[0]);
        if (pin.value !== "latest") survey.add(pin);
        for (const item of found) if (item.id !== pin.value) survey.add(new Option(item.label, item.id));
        survey.value = pin.value;
        byId("note").textContent = found.length ? "Choose a survey above." : "No named surveys here.";
      } catch {
        if (!signal.aborted) byId("note").textContent = "Survey lookup failed. Try again.";
      } finally {
        if (!signal.aborted) byId("find").disabled = false;
      }
    };
    function moving() {
      if (!selected.length) return;
      stalePath = location.pathname;
      clear();
      stopLookup();
      message("Waiting for the map position to update.", true);
    }
    function down(e) {
      pointer = { x: e.clientX, y: e.clientY };
    }
    function move(e) {
      if (pointer && Math.hypot(pointer.x - e.clientX, pointer.y - e.clientY) > 4 && !pointer.dragged) {
        pointer.dragged = true;
        moving();
      }
    }
    function up() {
      if (!pointer) return;
      pointer = null;
      if (stalePath !== location.pathname && selected.length && !surface.childElementCount) schedule();
    }
    function schedule() {
      clear();
      stopLookup();
      timer = setTimeout(paint, 300);
    }
    const events = new AbortController();
    const listen = (node, type, fn) => node.addEventListener(type, fn, { passive: true, capture: true, signal: events.signal });
    listen(map2, "pointerdown", down);
    listen(window, "pointermove", move);
    listen(window, "pointerup", up);
    listen(window, "pointercancel", up);
    listen(map2, "wheel", moving);
    listen(map2, "dblclick", moving);
    function sync() {
      const rect = map2.getBoundingClientRect();
      const frameKey = [rect.left, rect.top, rect.width, rect.height].join();
      if (frame !== frameKey) {
        const offset = rect.height > 360 ? 80 : 48;
        Object.assign(anchor.style, {
          left: rect.left + "px",
          top: rect.top + offset + "px",
          width: rect.width + "px",
          height: rect.height - offset + "px"
        });
        frame = frameKey;
      }
      const key = `${frame}:${location.pathname}`;
      if (lastView === key) return;
      lastView = key;
      if (stalePath !== location.pathname) stalePath = null;
      if (selected.length) schedule();
    }
    sync();
    return {
      surface,
      sync,
      destroy() {
        clear();
        stopLookup();
        events.abort();
        source.clear();
        remove();
        anchor.remove();
        surface.remove();
      }
    };
  }
  var map;
  var active;
  function reconcile() {
    if (!document.body) return;
    const next = /^\/maps(?:\/|$)/.test(location.pathname) ? findMap() : null;
    if (map !== next || active && !active.surface.isConnected) {
      active?.destroy();
      map = next;
      active = map ? mount(map) : null;
    } else active?.sync();
  }
  reconcile();
  setInterval(reconcile, 300);
})();

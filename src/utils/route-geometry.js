// Route-corridor geometry for [lng, lat] paths: distances along the planned
// route, nearest-pass lookup, and the slippy-map tiles a corridor touches.
const EARTH_R = 6371008.8;
const RAD = Math.PI / 180;
const M_PER_DEG_LAT = EARTH_R * RAD;

const validPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const clampFraction = (v) => Math.max(0, Math.min(1, v));

export function haversine(a, b) {
	const dLat = (b[1] - a[1]) * RAD, dLng = (b[0] - a[0]) * RAD;
	const s = Math.sin(dLat / 2) ** 2 +
		Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
	return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
}

// Join the planner's per-segment paths into continuous parts. Consecutive
// segments share their end/start marker; a larger gap starts a new part so
// distance along the route never includes the jump between separate lines.
export function routeParts(paths, joinMeters = 30) {
	const parts = [];
	let current = null;
	for (const path of paths || []) {
		const points = (path || []).filter(validPoint);
		if (points.length < 2) continue;
		const continues = current &&
			haversine(current[current.length - 1], points[0]) <= joinMeters;
		if (!continues) {
			current = [];
			parts.push(current);
		} else {
			const last = current[current.length - 1], first = points[0];
			// Keep the next segment's first vertex when a small tolerance joined it.
			if (last[0] !== first[0] || last[1] !== first[1]) current.push([first[0], first[1]]);
		}
		for (const p of points.slice(continues ? 1 : 0)) {
			const last = current[current.length - 1];
			if (!last || last[0] !== p[0] || last[1] !== p[1]) current.push([p[0], p[1]]);
		}
	}
	return parts.filter((part) => part.length > 1);
}

// Cumulative metres per vertex; later parts continue the running total.
export function measureRoute(parts) {
	let total = 0, latSum = 0, count = 0;
	const measured = [];
	for (const points of parts || []) {
		const cum = [total];
		for (let i = 1; i < points.length; i++) {
			total += haversine(points[i - 1], points[i]);
			cum.push(total);
		}
		for (const p of points) { latSum += p[1]; count++; }
		measured.push({ points, cum });
	}
	return { parts: measured, total, lat0: count ? latSum / count : 0 };
}

// Spatial index for nearest-pass queries. The route is projected onto a
// local equirectangular plane centred on its mean latitude, which keeps
// corridor offsets within a few percent across a long day's route.
export function createRouteIndex(route, radius) {
	const kx = M_PER_DEG_LAT * Math.cos(route.lat0 * RAD);
	const ky = M_PER_DEG_LAT;
	const cell = Math.max(radius * 2, 200);
	const grid = new Map();
	const add = (key, seg) => {
		const list = grid.get(key);
		if (list) list.push(seg);
		else grid.set(key, [seg]);
	};
	for (const [part, { points, cum }] of route.parts.entries()) {
		for (let i = 1; i < points.length; i++) {
			const dx = points[i][0] - points[i - 1][0], dy = points[i][1] - points[i - 1][1];
			const len = Math.hypot(dx * kx, dy * ky);
			const seg = {
				part,
				ax: points[i - 1][0] * kx, ay: points[i - 1][1] * ky,
				bx: points[i][0] * kx, by: points[i][1] * ky,
				along: cum[i - 1], len: cum[i] - cum[i - 1],
				nx: len ? dx * kx / len : 0, ny: len ? dy * ky / len : 0,
			};
			const x0 = Math.floor((Math.min(seg.ax, seg.bx) - radius) / cell);
			const x1 = Math.floor((Math.max(seg.ax, seg.bx) + radius) / cell);
			// For long diagonal legs, indexing the entire bounding rectangle
			// can allocate millions of cells. Clip to each column plus the
			// search radius, retaining the original segment for projection.
			const yAt = x => seg.ay + (seg.by - seg.ay) * clampFraction((x - seg.ax) / (seg.bx - seg.ax));
			for (let cx = x0; cx <= x1; cx++) {
				const a = x1 - x0 < 3 ? seg.ay : yAt(cx * cell - radius);
				const b = x1 - x0 < 3 ? seg.by : yAt((cx + 1) * cell + radius);
				const y0 = Math.floor((Math.min(a, b) - radius) / cell);
				const y1 = Math.floor((Math.max(a, b) + radius) / cell);
				for (let cy = y0; cy <= y1; cy++) add(cx + "," + cy, seg);
			}
		}
	}
	return { kx, ky, cell, grid, radius, total: route.total };
}

// Every distinct pass of the route within `radius` of a point, earliest
// first: an out-and-back route returns one entry per direction, a lapped one
// an entry per lap. Each entry is the closest approach on that pass
// ({ along, offset } in metres).
export function routePasses(index, lng, lat) {
	const px = lng * index.kx, py = lat * index.ky;
	const segs = index.grid.get(Math.floor(px / index.cell) + "," + Math.floor(py / index.cell));
	if (!segs) return [];
	const hits = [];
	for (const s of segs) {
		const dx = s.bx - s.ax, dy = s.by - s.ay;
		const len2 = dx * dx + dy * dy;
		const mid = len2 ? ((px - s.ax) * dx + (py - s.ay) * dy) / len2 : 0;
		const t = clampFraction(mid);
		const offset = Math.hypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
		if (offset > index.radius) continue;
		// Where this segment enters and leaves the corridor around the point.
		const away2 = (px - (s.ax + mid * dx)) ** 2 + (py - (s.ay + mid * dy)) ** 2;
		const half = len2 ? Math.sqrt(Math.max(0, index.radius ** 2 - away2) / len2) : 0;
		const edge = (f) => ({ along: s.along + f * s.len, x: s.ax + f * dx, y: s.ay + f * dy });
		hits.push({
			along: s.along + t * s.len, offset, nx: s.nx, ny: s.ny, part: s.part,
			enter: edge(clampFraction(mid - half)), exit: edge(clampFraction(mid + half)),
		});
	}
	hits.sort((a, b) => a.along - b.along);
	const gap = Math.max(index.radius * 4, 400);
	const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
	// A route that left the corridor and came back nearer to where this pass
	// began than to where it ended has lapped, however short the lap. One that
	// merely strays outside re-enters further on and stays the same pass.
	const lapped = (group, hit) => hit.enter.along - group.exit.along > 1 &&
		distance(hit.enter, group.enter) < distance(hit.enter, group.exit);
	const same = (a, b) => Math.abs(a - b) < 0.01;
	const atStart = (hit, g) => same(hit.along, g.enter.along);
	const atEnd = (hit, g) => same(hit.along, g.exit.along);
	const passes = [];
	let group = null;
	for (const hit of hits) {
		const samePass = group && hit.part === group.part && hit.along - group.last <= gap &&
			hit.nx * group.nx + hit.ny * group.ny > 0 && !lapped(group, hit);
		if (!samePass) {
			group = { best: hit, last: hit.along, nx: hit.nx, ny: hit.ny, part: hit.part,
				enter: hit.enter, exit: hit.exit, firstLow: hit, lastLow: hit };
			passes.push(group);
		} else {
			group.last = hit.along;
			group.exit = hit.exit;
			// The first and last closest approaches within this pass.
			if (atEnd(group.firstLow, group.firstLow) && !atStart(hit, hit)) group.firstLow = hit;
			if (!atStart(hit, hit)) group.lastLow = hit;
			if (hit.offset < group.best.offset) group.best = hit;
		}
	}
	// A turn within the corridor splits the route there, but it is only a
	// second pass if the route approaches the point again. A side whose closest
	// point is the turn itself goes when the other side's closest point is that
	// same point, or is reached from the turn without first moving away.
	const joined = (a, b) => a && b && a.part === b.part && same(a.exit.along, b.enter.along);
	return passes.filter((g, i) => {
		const prev = passes[i - 1], next = passes[i + 1];
		if (joined(prev, g) && atStart(g.best, g) && same(prev.lastLow.along, prev.best.along)) return false;
		return !(joined(g, next) && atEnd(g.best, g) && !atStart(next.best, next) &&
			same(next.firstLow.along, next.best.along));
	}).map(({ best }) => ({ along: best.along, offset: best.offset }));
}

// Cheap fingerprint of the planner's paths (order, segmenting and ~0.1 m
// coordinates) so an edited route can be told apart from a re-drawn one.
export function routeSignature(paths) {
	let h = 0x811c9dc5, n = 0;
	const mix = (v) => { h = Math.imul(h ^ (v | 0), 0x01000193) >>> 0; };
	for (const path of paths || []) {
		mix(0x7fffffff);
		for (const p of path || []) {
			if (!validPoint(p)) continue;
			mix(Math.round(p[0] * 1e6));
			mix(Math.round(p[1] * 1e6));
			n++;
		}
	}
	return n + ":" + h.toString(16);
}

// Longest stretch of [0, total] metres with no stop, given the distances
// along the route at which stops are passed. Route start and end bound it.
export function longestGap(alongs, total) {
	if (!(total > 0)) return null;
	const stops = (alongs || []).filter(Number.isFinite)
		.map((a) => Math.max(0, Math.min(total, a))).sort((a, b) => a - b);
	let prev = 0, best = null;
	for (const at of [...stops, total]) {
		if (!best || at - prev > best.length) best = { from: prev, to: at, length: at - prev };
		prev = at;
	}
	return best;
}

// The [lng, lat] polylines covering metres `from`..`to` along a measured
// route; a stretch spanning separate parts yields one polyline per part.
export function sliceRoute(route, from, to) {
	if (!(to > from)) return [];
	const out = [];
	const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
	for (const { points, cum } of route.parts) {
		const piece = [];
		const add = (point) => {
			const last = piece[piece.length - 1];
			if (!last || last[0] !== point[0] || last[1] !== point[1]) piece.push(point);
		};
		for (let i = 1; i < points.length; i++) {
			const a = cum[i - 1], b = cum[i];
			if (b <= from || a >= to || b <= a) continue;
			if (!piece.length)
				add(a >= from ? points[i - 1] : lerp(points[i - 1], points[i], (from - a) / (b - a)));
			add(b <= to ? points[i] : lerp(points[i - 1], points[i], (to - a) / (b - a)));
		}
		if (piece.length > 1) out.push(piece);
	}
	return out;
}

export function lngLatToTile(lng, lat, z) {
	const n = 2 ** z;
	const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat)) * RAD;
	const x = Math.floor((lng + 180) / 360 * n);
	const y = Math.floor((1 - Math.log(Math.tan(clampedLat) + 1 / Math.cos(clampedLat)) / Math.PI) / 2 * n);
	return [Math.max(0, Math.min(n - 1, x)), Math.max(0, Math.min(n - 1, y))];
}

// Tiles covering the corridor within `radius` of the route. Samples every
// `step` metres and adds the tiles touching each sample's buffered box, so
// no corridor point lies outside the returned set.
export function routeTiles(route, radius, z, step = 200) {
	const tiles = new Map();
	const reach = radius + step;
	const addBox = (p) => {
		const dLat = reach / M_PER_DEG_LAT;
		const dLng = dLat / Math.max(0.01, Math.cos(p[1] * RAD));
		const [x0, y0] = lngLatToTile(p[0] - dLng, p[1] + dLat, z);
		const [x1, y1] = lngLatToTile(p[0] + dLng, p[1] - dLat, z);
		for (let x = x0; x <= x1; x++) {
			for (let y = y0; y <= y1; y++) tiles.set(x + "/" + y, [x, y]);
		}
	};
	for (const { points } of route.parts) {
		addBox(points[0]);
		for (let i = 1; i < points.length; i++) {
			const a = points[i - 1], b = points[i];
			const steps = Math.ceil(haversine(a, b) / step);
			for (let k = 1; k <= steps; k++) {
				const t = k / steps;
				addBox([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
			}
		}
	}
	return [...tiles.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

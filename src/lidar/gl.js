// Orthographic orbit around the centre sample. Work in tile-local metres:
// absolute Web Mercator coordinates lose precision on the graphics card.
const vertex = `#version 300 es
uniform highp sampler2D heights;
uniform vec2 offset, scale;
uniform vec4 rotation;
uniform float stepSize, centre, lift, depth;
out vec2 uv;
out float coverage;
void main() {
	ivec2 p = ivec2(gl_VertexID % 257, gl_VertexID / 257);
	float h = texelFetch(heights, p + ivec2(16), 0).r;
	coverage = isnan(h) ? 0. : 1.;
	float z = coverage == 0. ? 0. : (h - centre) * lift;
	vec2 xy = offset + vec2(p) * stepSize;
	float right = dot(xy, rotation.xy);
	float forward = dot(xy, vec2(rotation.y, -rotation.x));
	float up = forward * rotation.z + z * rotation.w;
	gl_Position = vec4(vec2(right, up) * scale, (forward * rotation.w - z * rotation.z) / depth, 1.);
	uv = (vec2(p) + 0.5) / 257.;
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D colour;
in vec2 uv;
in float coverage;
out vec4 pixel;
void main() {
	if (coverage < .999) discard;
	vec4 tint = texture(colour, uv);
	if (tint.a < .5) discard;
	pixel = vec4(tint.rgb,1.);
}`;

export function terrainRenderer(canvas) {
	const gl = canvas.getContext("webgl2", { alpha: false, antialias: true });
	if (!gl) throw new Error("WebGL 2 required");
	const program = gl.createProgram();
	for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, code);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
		gl.attachShader(program, shader);
		gl.deleteShader(shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
	gl.useProgram(program);
	const u = {};
	for (const key of ["heights", "colour", "rotation", "offset", "scale", "stepSize", "lift", "centre", "depth"]) {
		u[key] = gl.getUniformLocation(program, key);
	}
	gl.uniform1i(u.heights, 0);
	gl.uniform1i(u.colour, 1);
	gl.enable(gl.DEPTH_TEST);
	gl.clearColor(0.82, 0.86, 0.85, 1);
	// Full detail is ordered in square patches so an offscreen hillside
	// costs no vertices. Adjacent patches share their boundary samples.
	const patch = 32;
	const patchCount = patch * (2 * (patch + 1) + 1);
	const grids = new Map();
	function grid(stride) {
		if (!grids.has(stride)) {
			const ids = [];
			const size = stride === 1 ? patch : 256;
			for (let top = 0; top < 256; top += size) for (let left = 0; left < 256; left += size) {
				for (let y = top; y < top + size; y += stride) {
					for (let x = left; x <= left + size; x += stride) ids.push(y * 257 + x, (y + stride) * 257 + x);
					ids.push(0xffffffff);
				}
			}
			const buffer = gl.createBuffer();
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ids), gl.STATIC_DRAW);
			grids.set(stride, { buffer, count: ids.length });
		}
		return grids.get(stride);
	}
	function bind(unit, texture) {
		gl.activeTexture(gl.TEXTURE0 + unit);
		gl.bindTexture(gl.TEXTURE_2D, texture);
	}
	function texture(unit, filter) {
		const tex = gl.createTexture();
		bind(unit, tex);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		return tex;
	}
	return {
		upload(tile, rgba) {
			if (!tile.heightMap) {
				tile.heightMap = texture(0, gl.NEAREST);
				const { width, heights } = tile.data;
				tile.low = Infinity;
				tile.high = -Infinity;
				tile.patches = [];
				for (let top = 0; top < 256; top += patch) for (let left = 0; left < 256; left += patch) {
					let low = Infinity, high = -Infinity, hasGaps = false;
					for (let y = top; y <= top + patch; y++) {
						const start = (16 + y) * width + 16 + left;
						for (let i = start; i <= start + patch; i++) {
							const h = heights[i];
							if (h !== h) hasGaps = true;
							if (h < low) low = h;
							if (h > high) high = h;
						}
					}
					tile.low = Math.min(tile.low, low);
					tile.high = Math.max(tile.high, high);
					if (hasGaps) tile.hasGaps = true;
					tile.patches.push({ x: left + patch / 2, y: top + patch / 2, low, high, hasGaps });
				}
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, width, width, 0, gl.RED, gl.FLOAT, heights);
				tile.tint = texture(1, gl.LINEAR);
			}
			bind(1, tile.tint);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 257, 257, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
		},
		draw(tiles, { centre, bearing, tilt, span, step, x, y, lift, moving, preview }) {
			const aspect = canvas.height / canvas.width;
			gl.viewport(0, 0, canvas.width, canvas.height);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.uniform4f(u.rotation, Math.cos(bearing), Math.sin(bearing), Math.cos(tilt), Math.sin(tilt));
			gl.uniform2f(u.scale, 2 / span, 2 / (span * aspect));
			gl.uniform1f(u.depth, Math.max(span * 6, 16000));
			gl.uniform1f(u.centre, centre);
			gl.uniform1f(u.lift, lift);
			gl.uniform1f(u.stepSize, step);
			// Keep every tile on the same grid. Don't widen missing-ground
			// boundaries on the faster preview mesh.
			if (preview) tiles = Array.from(tiles);
			const coarse = preview && !tiles.some(t => t.hasGaps);
			const { buffer, count } = grid(moving ? (coarse ? 8 : 4) : 1);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
			const cos = Math.cos(bearing), sin = Math.sin(bearing);
			const reach = 128 * step * (Math.abs(cos) + Math.abs(sin));
			const pitch = Math.cos(tilt), rise = lift * Math.sin(tilt), edge = span * aspect / 2;
			function visible(midX, midY, radius, { low, high, hasGaps }) {
				if (low > high) return false;
				// Missing vertices have zero lift in the vertex shader. Include
				// that position in the bounds for triangles bordering a hole.
				if (hasGaps) {
					low = Math.min(low, centre);
					high = Math.max(high, centre);
				}
				if (Math.abs(midX * cos + midY * sin) - radius > span / 2) return false;
				const up = (midX * sin - midY * cos) * pitch, far = radius * pitch;
				return up + far + (high - centre) * rise >= -edge && up - far + (low - centre) * rise <= edge;
			}
			for (const tile of tiles) {
				if (!tile.tint) continue;
				const west = (tile.x * 256 - x) * step, north = (tile.y * 256 - y) * step;
				// Skip tiles whose box, including its heights, projects off the screen.
				if (!visible(west + 128 * step, north + 128 * step, reach, tile)) continue;
				gl.uniform2f(u.offset, west, north);
				bind(0, tile.heightMap);
				bind(1, tile.tint);
				if (moving) {
					gl.drawElements(gl.TRIANGLE_STRIP, count, gl.UNSIGNED_INT, 0);
					continue;
				}
				// Submit adjacent visible patches together, including across rows.
				let first = -1;
				for (let i = 0; i <= tile.patches.length; i++) {
					const p = tile.patches[i];
					if (p && visible(west + p.x * step, north + p.y * step, reach * patch / 256, p)) {
						if (first < 0) first = i;
					} else if (first >= 0) {
						gl.drawElements(gl.TRIANGLE_STRIP, (i - first) * patchCount, gl.UNSIGNED_INT, first * patchCount * 4);
						first = -1;
					}
				}
			}
		},
		release(tile) {
			if (tile.heightMap) gl.deleteTexture(tile.heightMap);
			if (tile.tint) gl.deleteTexture(tile.tint);
		},
		destroy() {
			for (const { buffer } of grids.values()) gl.deleteBuffer(buffer);
			gl.deleteProgram(program);
			gl.getExtension("WEBGL_lose_context")?.loseContext();
		},
	};
}

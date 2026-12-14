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
	// Primitive restart between rows. Share index buffers across all tiles.
	const grids = new Map();
	function grid(stride) {
		if (!grids.has(stride)) {
			const ids = [];
			for (let y = 0; y < 256; y += stride) {
				for (let x = 0; x <= 256; x += stride) ids.push(y * 257 + x, (y + stride) * 257 + x);
				ids.push(0xffffffff);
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
				for (const h of heights) { // NaN fails both comparisons
					if (h !== h) tile.hasGaps = true;
					if (h < tile.low) tile.low = h;
					if (h > tile.high) tile.high = h;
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
			for (const tile of tiles) {
				if (!tile.tint) continue;
				const west = (tile.x * 256 - x) * step, north = (tile.y * 256 - y) * step;
				// Skip tiles whose box, including its heights, projects off the screen.
				const midX = west + 128 * step, midY = north + 128 * step;
				if (Math.abs(midX * cos + midY * sin) - reach > span / 2) continue;
				const up = (midX * sin - midY * cos) * Math.cos(tilt), rise = lift * Math.sin(tilt);
				const far = reach * Math.cos(tilt), edge = span * aspect / 2;
				if (up + far + (tile.high - centre) * rise < -edge || up - far + (tile.low - centre) * rise > edge) continue;
				gl.uniform2f(u.offset, west, north);
				bind(0, tile.heightMap);
				bind(1, tile.tint);
				gl.drawElements(gl.TRIANGLE_STRIP, count, gl.UNSIGNED_INT, 0);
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

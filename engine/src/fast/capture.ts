/**
 * Takes the finished picture off the page without a screenshot: the browser draws the page's element straight into a canvas
 * on the graphics card ("HTML in canvas", Chrome 158 and later), a small program there lays it over the recording, turns the result into
 * the NV12 pixels a video encoder wants (BT.709, limited range), and those come over to the page while the next picture is
 * already being made.
 *
 * Two detours are expensive and avoided here (Chrome 158): WebGL can take an element itself, and a canvas can be uploaded into
 * a texture of fixed size (texStorage2D); both go through main memory and back, 8 ms for each picture.
 */
export interface Under {
	picture: VideoFrame;
	/** Where the whole picture lies, in pixels of the finished frame, and the part of the frame it may show in. */
	at: { x: number; y: number; w: number; h: number };
	inside: { x0: number; y0: number; x1: number; y1: number };
	/** How the recording has to be turned to stand upright: 0, 90, 180 or 270 degrees. */
	turn: number;
	/** CSS blur in pixels of the finished frame: the camera on the move. */
	blur: number;
}
export interface Capture {
	canvas: HTMLCanvasElement;
	/** Bytes of one row; a picture has height × 1.5 of them. */
	stride: number;
	/** Draws the element as it was painted last, over the recording if there is one. The bytes follow. */
	take(element: Element, under: Under | null): Promise<Uint8Array<ArrayBuffer>>;
	/** The same as a picture for the browser's own encoder, which stays on the graphics card. */
	shoot(element: Element, under: Under | null, time: number, duration: number): VideoFrame;
	/** What the browser's encoder makes of colours: most turn them into full range, and `shoot` allows for that. */
	range: 'full' | 'limited';
}
export type PaintCanvas = HTMLCanvasElement & { requestPaint(): void };
type Drawing = CanvasRenderingContext2D & { drawElementImage?: (element: Element, x: number, y: number, w: number, h: number, o?: { preserveElementGeometry: boolean }) => void };

const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

// What both programs share: a pixel of the finished picture.
const PIXEL = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D page, film, soft; uniform ivec2 size; uniform bool blurred; uniform vec4 at, inside; uniform bool has; uniform mat2 turn; uniform float level; // level < 0: not smaller than it was recorded
out vec4 o;
vec3 shot(vec2 m) {
	vec2 uv = (m - at.xy) / at.zw - 0.5;
	if (level < 0.0) return textureLod(film, turn * uv + 0.5, 0.0).rgb;
	// Smaller: the mean of four places inside the pixel, so that fine lines neither vanish nor flicker.
	vec2 d = 0.25 / at.zw; vec3 c = vec3(0.0);
	for (int i = 0; i < 4; i++) c += textureLod(film, turn * (uv + d * vec2(i % 2 * 2 - 1, i / 2 * 2 - 1)) + 0.5, level).rgb;
	return c * 0.25;
}
vec3 pixel(ivec2 q) {
	q = clamp(q, ivec2(0), size - 1);
	vec4 over = texelFetch(page, q, 0);
	if (!has || over.a >= 0.999) return over.rgb;
	vec2 m = vec2(q) + 0.5;
	vec2 c = clamp(m - inside.xy + 0.5, 0.0, 1.0) * clamp(inside.zw - m + 0.5, 0.0, 1.0); // (an edge between two pixels is drawn as one)
	return over.rgb + (1.0 - over.a) * c.x * c.y * (blurred ? texelFetch(soft, q, 0).rgb : shot(m));
}
`;

// One output pixel carries four bytes: four brightness values in the upper two thirds, two pairs of colour values below.
const BYTES = PIXEL + `
float luma(vec3 c) { return (16.0 + 219.0 * dot(c, vec3(0.2126, 0.7152, 0.0722))) / 255.0; }
// A colour sample is the mean of its four pixels. (H.264 would put it at the left edge; browsers and ffmpeg read it from the middle, and measured it is nearer.)
vec2 chroma(ivec2 q) {
	vec3 c = (pixel(q) + pixel(q + ivec2(1, 0)) + pixel(q + ivec2(0, 1)) + pixel(q + ivec2(1, 1))) * 0.25;
	float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
	return (128.0 + 224.0 * vec2((c.b - y) / 1.8556, (c.r - y) / 1.5748)) / 255.0;
}
void main() {
	ivec2 q = ivec2(gl_FragCoord.xy);
	if (q.y < size.y) { ivec2 a = ivec2(q.x * 4, q.y); o = vec4(luma(pixel(a)), luma(pixel(a + ivec2(1, 0))), luma(pixel(a + ivec2(2, 0))), luma(pixel(a + ivec2(3, 0)))); }
	else { ivec2 a = ivec2(q.x * 4, (q.y - size.y) * 2); o = vec4(chroma(a), chroma(a + ivec2(2, 0))); }
}`;

// A plain picture. The encoder will take it for full range, so the limited range the video is to have is worked in here:
// brightness from 16 to 235 and colour from 16 to 240, out of 255.
const PICTURE = PIXEL + `
uniform bool squeeze;
void main() {
	vec3 c = pixel(ivec2(int(gl_FragCoord.x), size.y - 1 - int(gl_FragCoord.y)));
	float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
	o = vec4(squeeze ? (16.0 + 219.0 * y + 224.0 * (c - y)) / 255.0 : c, 1.0);
}`;

// A blurred recording: first the picture as it lies, then the same weights across and down. What lies outside it is nothing,
// so its edges fade, exactly as with CSS.
const LAID = PIXEL + `
void main() {
	vec2 m = gl_FragCoord.xy - vec2(MARGIN), c = clamp(m - at.xy + 0.5, 0.0, 1.0) * clamp(at.xy + at.zw - m + 0.5, 0.0, 1.0);
	o = vec4(shot(clamp(m, at.xy + 0.5, at.xy + at.zw - 0.5)), 1.0) * c.x * c.y;
}`;
const SOFTEN = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D from; uniform ivec2 along, shift; uniform float sigma; out vec4 o;
void main() {
	ivec2 q = ivec2(gl_FragCoord.xy) + shift, last = textureSize(from, 0) - 1; int n = int(ceil(sigma * 3.0));
	vec4 sum = vec4(0.0); float whole = 0.0;
	for (int i = -n; i <= n; i++) { float w = exp(-0.5 * float(i * i) / (sigma * sigma)); ivec2 p = q + along * i; whole += w; if (all(greaterThanEqual(p, ivec2(0))) && all(lessThanEqual(p, last))) sum += w * texelFetch(from, p, 0); }
	o = sum / whole;
}`;
/** Room around the frame for the blur to look at. */
const MARGIN = 24;

const soon = () => new Promise<void>((done) => setTimeout(done, 1));

export function openCapture(width: number, height: number): Capture {
	const canvas = document.createElement('canvas');
	canvas.setAttribute('content', 'drawable');
	canvas.width = width; canvas.height = height;
	// Nobody looks at this page: shown tiny, the browser has nothing to do for it.
	Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', width: '16px', height: '16px' });
	const x = canvas.getContext('2d') as Drawing | null;
	const board = document.createElement('canvas'); board.width = width; board.height = height;
	const gl = board.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
	if (!gl || !x?.drawElementImage || !('requestPaint' in canvas)) throw new Error('this browser cannot draw a page into a canvas');
	const shader = (type: number, source: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); return s; };
	const make = (fragment: string) => {
		const program = gl.createProgram()!, place = (name: string) => gl.getUniformLocation(program, name);
		gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
		gl.bindAttribLocation(program, 0, 'p'); gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
		gl.useProgram(program); gl.uniform2i(place('size'), width, height); gl.uniform1i(place('page'), 0); gl.uniform1i(place('film'), 1);
		gl.uniform1i(place('soft'), 2);
		return { program, at: place('at'), inside: place('inside'), has: place('has'), turn: place('turn'), level: place('level'), squeeze: place('squeeze'), blurred: place('blurred'), along: place('along'), shift: place('shift'), sigma: place('sigma') };
	};
	const bytesProgram = make(BYTES), pictureProgram = make(PICTURE);
	let blurring: { laid: typeof bytesProgram; soften: typeof bytesProgram; first: [WebGLFramebuffer, WebGLTexture]; second: [WebGLFramebuffer, WebGLTexture]; out: [WebGLFramebuffer, WebGLTexture] } | null = null;
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	const texture = (unit: number, filter: number) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
	texture(0, gl.NEAREST); texture(1, gl.LINEAR);
	const across = Math.ceil(width / 4), rows = height + height / 2, bytes = across * 4 * rows;
	const target = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, target); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, across, rows);
	const packed = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, packed); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, target);
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
	/** The recording, blurred, into the third texture. The recording itself has to be in the second already. */
	const soften = (set: (how: typeof bytesProgram) => void, sigma: number) => {
		const W = width + 2 * MARGIN, H = height + 2 * MARGIN;
		if (!blurring) {
			const layer = (w: number, h: number): [WebGLFramebuffer, WebGLTexture] => {
				const t = gl.createTexture(), f = gl.createFramebuffer(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
				gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return [f, t];
			};
			blurring = { laid: make(LAID.replace('MARGIN', `${MARGIN}.0`)), soften: make(SOFTEN), first: layer(W, H), second: layer(W, H), out: layer(width, height) };
		}
		const { laid, soften: how, first: a, second: b, out } = blurring, bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, view = gl.getParameter(gl.VIEWPORT) as Int32Array;
		gl.activeTexture(gl.TEXTURE2);
		gl.useProgram(laid.program); set(laid); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, a[0]); gl.viewport(0, 0, W, H); gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.useProgram(how.program); gl.uniform1f(how.sigma, sigma); gl.uniform1i(gl.getUniformLocation(how.program, 'from'), 2);
		gl.uniform2i(how.along, 1, 0); gl.uniform2i(how.shift, 0, 0); gl.bindTexture(gl.TEXTURE_2D, a[1]); gl.bindFramebuffer(gl.FRAMEBUFFER, b[0]); gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.uniform2i(how.along, 0, 1); gl.uniform2i(how.shift, MARGIN, MARGIN); gl.bindTexture(gl.TEXTURE_2D, b[1]); gl.bindFramebuffer(gl.FRAMEBUFFER, out[0]); gl.viewport(0, 0, width, height); gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.bindTexture(gl.TEXTURE_2D, out[1]); gl.bindFramebuffer(gl.FRAMEBUFFER, bound); gl.viewport(view[0], view[1], view[2], view[3]);
	};
	/** The page and the recording into their textures, and both through a program. */
	const draw = (how: typeof bytesProgram, element: Element, under: Under | null) => {
		x.clearRect(0, 0, width, height);
		x.drawElementImage!(element, 0, 0, width, height, { preserveElementGeometry: true });
		gl.useProgram(how.program);
		gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
		gl.uniform1i(how.has, under ? 1 : 0);
		if (under) {
			const p = under.picture, a = (under.turn * Math.PI) / 180, side = under.turn % 180 !== 0;
			gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p);
			const times = (side ? p.displayHeight : p.displayWidth) / under.at.w, small = times > 1.01, copies = small ? Math.max(0, Math.ceil(Math.log2(times) - 0.01) - 1) : 0;
			if (copies) gl.generateMipmap(gl.TEXTURE_2D);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, copies ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR);
			const set = (h: typeof how) => {
				gl.uniform1f(h.level, small ? copies : -1);
				gl.uniform4f(h.at, under.at.x, under.at.y, under.at.w, under.at.h);
				gl.uniform4f(h.inside, under.inside.x0, under.inside.y0, under.inside.x1, under.inside.y1);
				gl.uniformMatrix2fv(h.turn, false, [Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a)].map(Math.round));
			};
			if (under.blur > 0) { soften(set, under.blur); gl.useProgram(how.program); }
			set(how); gl.uniform1i(how.blurred, under.blur > 0 ? 1 : 0);
		}
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		if (first) { first = false; const wrong = gl.getError(); if (wrong) throw new Error(`the page could not be drawn (${wrong})`); } // (asking waits for the graphics card: once is enough)
	};
	const spare: WebGLBuffer[] = [];
	let first = true;
	return {
		canvas, stride: across * 4, range: 'full',
		shoot(element, under, time, duration) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, width, height);
			gl.useProgram(pictureProgram.program); gl.uniform1i(pictureProgram.squeeze, this.range === 'full' ? 1 : 0);
			draw(pictureProgram, element, under);
			return new VideoFrame(board, { timestamp: time, duration });
		},
		async take(element, under) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, packed); gl.viewport(0, 0, across, rows);
			draw(bytesProgram, element, under);
			let pack = spare.pop();
			if (pack) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack); else { pack = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack); gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ); }
			gl.readPixels(0, 0, across, rows, gl.RGBA, gl.UNSIGNED_BYTE, 0);
			gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
			const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!; gl.flush();
			while (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) { if (gl.isContextLost()) throw new Error('the graphics card gave up'); await soon(); }
			gl.deleteSync(fence);
			const out = new Uint8Array(bytes);
			gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
			spare.push(pack);
			return out;
		},
	};
}

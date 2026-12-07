/**
 * Horizont událostí — celá kniha jako jeden let k černé díře (Aetheris Scene Plugin API v2).
 * Loď vypravěče se s postupem v knize (`api.book.progress`) blíží k okraji, hlas posílá
 * disku vlny světla a lodní deník počítá, o kolik rychleji ubíhá čas doma.
 *
 * Ohyb světla je drahý, proto se na grafické kartě spočítá jen jednou pro danou vzdálenost
 * (mapa: kudy každý paprsek protne disk). Každý snímek už jen obarví mapu proudícím plynem.
 */
import { TAU, clamp, lerp, smooth, rng, glowSprite, titleCard } from './scene-kit.js';

const HISTORY = 40;                 // vzorky hlasu, které putují diskem dovnitř
const HISTORY_STEP = 0.07;          // s
const DISTANCE_STEPS = 60;          // na tolik dílů knihy se mapa přepočítává
const RENDER_PIXELS = 820 * 490;    // disk je měkký, plné rozlišení nepotřebuje

const VERTEX = `#version 300 es
void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Sledování paprsků v okolí díry (poloměr horizontu = 1). */
const MAP_SHADER = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uDist, uIncline, uRef;
layout(location = 0) out vec4 outHits;
layout(location = 1) out vec4 outSky;

float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
float fbm(vec2 p) {
    float sum = 0.0, amp = 0.5;
    for (int i = 0; i < 5; i++) {
        sum += amp * noise(p);
        p = p * 2.02 + vec2(11.3, 5.7);
        amp *= 0.5;
    }
    return sum;
}

void main() {
    // y roste dolů jako na 2D plátně
    vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
    vec2 s = vec2(px.x - uSize.x * 0.5, uSize.y * 0.47 - px.y) / uRef;
    float roll = -0.13;
    s = vec2(s.x * cos(roll) - s.y * sin(roll), s.x * sin(roll) + s.y * cos(roll));

    vec3 pos = vec3(0.0, sin(uIncline) * uDist, -cos(uIncline) * uDist);
    vec3 forward = -pos / uDist;
    vec3 dir = normalize(forward + vec3(1, 0, 0) * s.x + vec3(0.0, forward.z, -forward.y) * s.y);
    vec3 h = cross(pos, dir);
    float h2 = dot(h, h);

    vec4 hits = vec4(0.0);
    int count = 0;
    bool swallowed = false;
    for (int i = 0; i < 420; i++) {
        float r2 = dot(pos, pos), r = sqrt(r2);
        if (r < 1.0) { swallowed = true; break; }
        if (r > uDist + 12.0) break;
        float dt = clamp(r * 0.075, 0.05, 1.6);
        dir += pos * (-1.5 * h2 / (r2 * r2 * r)) * dt;
        vec3 next = pos + dir * dt;
        if (pos.y * next.y < 0.0) {
            vec3 c = mix(pos, next, pos.y / (pos.y - next.y));
            float q = length(c.xz);
            if (q > 2.4 && q < 13.0) {
                if (count == 0) hits.xy = vec2(q, atan(c.z, c.x));
                else hits.zw = vec2(q, atan(c.z, c.x));
                count++;
                if (count == 2) break;
            }
        }
        pos = next;
    }

    vec3 sky = vec3(0.0);
    float star = 0.0;
    if (!swallowed) {
        vec3 d = normalize(dir);
        float u = atan(d.x, d.z), v = asin(clamp(d.y, -1.0, 1.0));
        float neb = pow(fbm(vec2(u * 3.1 + 4.0, v * 5.5)), 3.2);
        float neb2 = pow(fbm(vec2(u * 5.0 + 20.0, v * 7.0 + 2.0)), 4.0);
        float band = exp(-pow((v + u * 0.35 - 0.05) / 0.22, 2.0));
        sky = vec3(0.008 + neb * 0.22 + neb2 * 0.7 * band,
                   0.010 + neb * 0.16 + neb2 * 0.42 * band,
                   0.028 + neb * 0.52 + neb2 * 0.62 * band);
        vec2 grid = vec2(u, v) * 150.0, cell = floor(grid);
        float seed = hash(cell), away = length(grid - cell - 0.5);
        if (seed > 0.975 - band * 0.012 && away < 0.3)
            star = (pow(hash(cell.yx + 7.0), 3.0) * 1.5 + 0.14) * (1.0 - away / 0.3) * 1.6;
    }
    outHits = hits;
    outSky = vec4(sky, star);
}`;

/** Obarvení mapy: proudící plyn, vlny hlasu a pozadí. */
const DRAW_SHADER = `#version 300 es
precision highp float;
uniform sampler2D uHits, uSky, uGas;
uniform float uTime, uTwinkle, uGlow;
uniform float uVoice[${HISTORY}];
uniform vec3 uTintHot, uTintCool;
out vec4 outColor;

float voiceAt(float q) {
    // nejnovější hlas je na vnějším okraji a putuje k díře
    float x = clamp((12.0 - q) / 9.2, 0.0, 1.0) * float(${HISTORY - 1});
    int i = int(x);
    return mix(uVoice[i], uVoice[min(i + 1, ${HISTORY - 1})], fract(x));
}

float gas(float q, float ang, float shift) {
    float swirl = ang + 9.0 / sqrt(q) + shift;
    vec2 coarse = vec2(swirl / 6.28318, q * 2.3 / 32.0);
    vec2 fine = vec2((swirl * 1.02 + q * 0.18) / 6.28318, q * 7.0 / 96.0);
    return texture(uGas, coarse).r * 0.65 + texture(uGas, fine).g * 0.5;
}

void disc(float q, float ang, inout vec3 color, inout float cover) {
    if (q <= 0.0 || cover > 0.98) return;
    // Keplerovské proudění; dvě prolínané fáze brání, aby se pruhy časem zamotaly
    float speed = 7.5 / pow(q, 1.5);
    float a = fract(uTime / 14.0), b = fract(a + 0.5);
    float wa = 1.0 - abs(a * 2.0 - 1.0);
    float n = gas(q, ang, (a - 0.5) * 14.0 * speed) * wa
            + gas(q, ang + 2.4, (b - 0.5) * 14.0 * speed) * (1.0 - wa);
    // prolnutí snižuje kontrast, tady se vrací
    n = 0.52 + (n - 0.52) / sqrt(wa * wa + (1.0 - wa) * (1.0 - wa));

    float wave = voiceAt(q);
    float ringA = exp(-pow((q - 5.6 - sin(ang * 7.0 + uTime * 0.6) * 0.35) / 0.24, 2.0));
    float ringB = exp(-pow((q - 8.4 - sin(ang * 11.0 - uTime * 0.4) * 0.30) / 0.20, 2.0));
    float lift = 1.0 + ringA * (0.35 + wave * 1.5) + ringB * (0.2 + wave * 1.2) + wave * wave * 0.55;

    float edge = smoothstep(2.4, 3.1, q) * (1.0 - smoothstep(7.5, 13.0, q));
    float side = cos(ang);
    float doppler = pow(max(0.0, 1.0 - 0.55 * side / sqrt(q * 0.55)), 2.2);
    float light = edge * pow(max(n, 0.0), 2.4) * 5.2 * pow(3.2 / q, 1.15) * doppler * lift * uGlow;
    float hot = 1.0 - smoothstep(2.6, 7.5, q);
    vec3 tone = mix(uTintCool, uTintHot, vec3(hot, hot * hot, hot * hot * hot));
    color += (1.0 - cover) * light * tone;
    cover += (1.0 - cover) * clamp(edge * (0.35 + n * 0.75), 0.0, 1.0) * 0.92;
}

void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec4 hits = texelFetch(uHits, p, 0);
    vec4 sky = texelFetch(uSky, p, 0);
    vec3 color = vec3(0.0);
    float cover = 0.0;
    disc(hits.x, hits.y, color, cover);
    disc(hits.z, hits.w, color, cover);
    float flicker = 1.0 + uTwinkle * sin(uTime * 5.0 + float((p.x / 3) * 17 + (p.y / 3) * 31));
    color += (1.0 - cover) * (sky.rgb + sky.a * flicker * vec3(1.0, 1.0, 1.1));
    outColor = vec4(pow(1.0 - exp(-color * 1.25), vec3(0.95)), 1.0);
}`;

/** Šum plynu, který navazuje sám na sebe v úhlu i poloměru (R hrubý, G jemný). */
function gasNoise() {
    const size = 512;
    const data = new Uint8Array(size * size * 4);
    const layer = (cellsX, cellsY, octaves, channel, seed) => {
        const random = rng(seed);
        const sum = new Float32Array(size * size);
        let amp = 0.5;
        for (let o = 0; o < octaves; o++) {
            const nx = cellsX << o, ny = cellsY << o;
            const grid = Float32Array.from({ length: nx * ny }, random);
            for (let y = 0; y < size; y++) {
                const gy = y / size * ny, y0 = gy | 0, fy = gy - y0, v = fy * fy * (3 - 2 * fy);
                const row0 = y0 * nx, row1 = ((y0 + 1) % ny) * nx;
                for (let x = 0; x < size; x++) {
                    const gx = x / size * nx, x0 = gx | 0, fx = gx - x0, u = fx * fx * (3 - 2 * fx);
                    const x1 = (x0 + 1) % nx;
                    sum[y * size + x] += amp * lerp(lerp(grid[row0 + x0], grid[row0 + x1], u), lerp(grid[row1 + x0], grid[row1 + x1], u), v);
                }
            }
            amp *= 0.5;
        }
        for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = clamp(sum[i]) * 255;
    };
    layer(14, 32, 4, 0, 11);
    layer(35, 96, 2, 1, 23);
    return { size, data };
}

function program(gl, fragment) {
    const result = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            console.warn('Horizont událostí:', gl.getShaderInfoLog(shader));
            return null;
        }
        gl.attachShader(result, shader);
    }
    gl.linkProgram(result);
    return gl.getProgramParameter(result, gl.LINK_STATUS) ? result : null;
}

/**
 * Jeden WebGL kontext pro živou scénu i náhledy (náhled běží v kopii scény, která se neuklízí,
 * a prohlížeč dovolí jen omezený počet kontextů).
 */
let shared;

function createRenderer() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
    const mapper = program(gl, MAP_SHADER), painter = program(gl, DRAW_SHADER);
    if (!mapper || !painter) return null;
    const noise = gasNoise();
    const gas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, gas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, noise.size, noise.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise.data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const names = p => new Proxy({}, { get: (cache, key) => cache[key] ??= gl.getUniformLocation(p, key) });
    return { canvas, gl, mapper, painter, gas, maps: new Map(), mapU: names(mapper), drawU: names(painter) };
}

function renderer() {
    if (shared === undefined || shared?.gl.isContextLost()) shared = createRenderer();
    return shared;
}

function floatTexture(gl, w, h) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return texture;
}

/** Mapa paprsků pro rozměr a vzdálenost; živá scéna a náhled mají každá svou. */
function rayMap(r, w, h, step) {
    const { gl } = r;
    const key = `${w}x${h}`;
    let map = r.maps.get(key);
    if (!map) {
        if (r.maps.size >= 3) {
            const [oldKey, old] = r.maps.entries().next().value;
            gl.deleteTexture(old.hits);
            gl.deleteTexture(old.sky);
            gl.deleteFramebuffer(old.frame);
            r.maps.delete(oldKey);
        }
        map = { hits: floatTexture(gl, w, h), sky: floatTexture(gl, w, h), frame: gl.createFramebuffer(), step: null };
        gl.bindFramebuffer(gl.FRAMEBUFFER, map.frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map.hits, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, map.sky, 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
        r.maps.set(key, map);
    }
    if (map.step !== step) {
        const p = step / DISTANCE_STEPS;
        gl.bindFramebuffer(gl.FRAMEBUFFER, map.frame);
        gl.viewport(0, 0, w, h);
        gl.useProgram(r.mapper);
        gl.uniform2f(r.mapU.uSize, w, h);
        gl.uniform1f(r.mapU.uDist, lerp(34, 19, p));
        gl.uniform1f(r.mapU.uIncline, lerp(0.10, 0.17, p));
        // na výšku se krajní cípy disku smí schovat za okraj, jinak by díra byla drobná
        gl.uniform1f(r.mapU.uRef, (w >= h ? Math.min(w, h * 1.9) : w * 1.22) / 1.15);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        map.step = step;
    }
    return map;
}

function paintHole(r, s, w, h, step, colors) {
    const { gl } = r;
    if (r.canvas.width !== w || r.canvas.height !== h) {
        r.canvas.width = w;
        r.canvas.height = h;
    }
    const map = rayMap(r, w, h, step);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(r.painter);
    [map.hits, map.sky, r.gas].forEach((texture, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.activeTexture(gl.TEXTURE0);
    const u = r.drawU;
    gl.uniform1i(u.uHits, 0);
    gl.uniform1i(u.uSky, 1);
    gl.uniform1i(u.uGas, 2);
    gl.uniform1f(u.uTime, s.clock);
    gl.uniform1f(u.uTwinkle, s.twinkle);
    gl.uniform1f(u.uGlow, 1.18 + s.voice * 0.14);
    gl.uniform1fv(u['uVoice[0]'], s.history);
    // paleta disk jen přibarví, aby zůstal žhavý
    const accent = colors.accent.map(v => v / Math.max(1, ...colors.accent));
    gl.uniform3f(u.uTintHot, 1.5, 1.2, 0.95);
    gl.uniform3f(u.uTintCool, ...[1.5, 0.55, 0.24].map((v, i) => lerp(v, accent[i] * 1.3, 0.1)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** Bez WebGL2 aspoň prostá silueta díry. */
function paintFallback(ctx, w, h, p) {
    ctx.fillStyle = '#05040c';
    ctx.fillRect(0, 0, w, h);
    const x = w / 2, y = h * 0.47, r = Math.min(w, h) * lerp(0.1, 0.18, p);
    ctx.lineWidth = r * 0.28;
    for (const [rx, ry, color] of [[1.25, 1.25, '#f0b070'], [3.1, 0.42, '#e07a38']]) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.ellipse(x, y, r * rx, r * ry, -0.13, 0, TAU);
        ctx.stroke();
    }
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(x, y, r, Math.PI, TAU);
    ctx.fill();
}

function duration(seconds) {
    const minutes = Math.round(seconds / 60);
    const d = Math.floor(minutes / 1440), h = Math.floor(minutes % 1440 / 60), m = minutes % 60;
    if (d) return `${d} d ${h} h`;
    if (h) return `${h} h ${m} min`;
    return `${m} min`;
}

const phaseName = p => p < 0.35 ? 'přiblížení' : p < 0.78 ? 'oběžná dráha' : 'poslední vysílání před ponorem';

/** Dráha lodi: od levého horního rohu k vnitřní hraně disku. */
function shipAt(w, h, p, clock) {
    const portrait = h > w;
    const x = lerp(w * 0.13, w * (portrait ? 0.34 : 0.33), p) + Math.sin(clock * 0.21) * w * 0.006;
    const y = lerp(h * (portrait ? 0.23 : 0.24), h * (portrait ? 0.39 : 0.36), p) + Math.cos(clock * 0.17) * h * 0.006;
    return { x, y };
}

function drawShip(ctx, api, s, base, p) {
    const { width: w, height: h } = api;
    const k = Math.max(0.55, Math.min(w, h) / 700);
    const { x, y } = shipAt(w, h, p, s.clock);
    const from = { x: x - 190 * k, y: y - 92 * k };
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = base;
    const trail = ctx.createLinearGradient(from.x, from.y, x, y);
    trail.addColorStop(0, 'rgba(90,170,255,0)');
    trail.addColorStop(1, 'rgba(150,215,255,0.9)');
    ctx.strokeStyle = trail;
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.quadraticCurveTo(x - 88 * k, y - 32 * k, x, y);
    ctx.stroke();

    const halo = (26 + s.voice * 22) * k;
    ctx.drawImage(s.halo, x - halo, y - halo, halo * 2, halo * 2);

    // vysílání: oblouky odcházejí, dokud vypravěč mluví; u okraje se zpomalují a rudnou
    ctx.lineWidth = 1.3 * k;
    for (const wave of s.waves) {
        const age = wave.age;
        const red = smooth(0.5, 1, p);
        ctx.strokeStyle = `rgb(${lerp(150, 255, red) | 0},${lerp(210, 150, red) | 0},${lerp(255, 120, red) | 0})`;
        ctx.globalAlpha = base * wave.power * Math.max(0, 1 - age) * 0.75;
        ctx.beginPath();
        ctx.arc(x, y, (16 + age * 105) * k, Math.PI - 0.55, Math.PI + 1.25);
        ctx.stroke();
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = base;
    ctx.translate(x, y);
    ctx.rotate(0.42);
    ctx.scale(k, k);
    ctx.fillStyle = '#eaf6ff';
    ctx.beginPath();
    ctx.moveTo(15, 0);
    ctx.lineTo(-9, -6);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-9, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,225,255,0.65)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(-1, 0, 5, 13, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
}

function drawLog(ctx, api, base, book, p) {
    const { width: w, height: h } = api;
    const size = clamp(Math.min(w, h) * 0.019, 11, 14);
    const x = Math.max(18, w * 0.03), y = Math.max(92, h * 0.15);
    const lines = [book && !book.external ? `LODNÍ DENÍK · ZÁZNAM ${book.chapterIndex + 1}` : 'LODNÍ DENÍK'];
    if (book && Number.isFinite(book.elapsedSec)) {
        // čím blíž k okraji, tím víc času mezitím uteče doma
        lines.push(`čas na palubě  ${duration(book.elapsedSec)}`);
        lines.push(`čas doma       ${duration(book.elapsedSec * (1 + p * p * 90))}`);
    }
    ctx.save();
    ctx.globalAlpha = base * 0.78;
    ctx.font = `${size}px Menlo, "Roboto Mono", monospace`;
    ctx.fillStyle = '#bedcff';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 5;
    lines.forEach((line, i) => ctx.fillText(line, x, y + i * size * 1.6));
    ctx.restore();
}

/** Spodní linka celé cesty; záložky na ní svítí jako bóje. */
function drawRoute(ctx, api, base, book, p) {
    const { width: w, height: h } = api;
    const size = clamp(Math.min(w, h) * 0.032, 15, 23);
    const left = w * 0.03, right = w * 0.97, y = h * 0.965;
    const at = value => lerp(left, right, clamp(value));
    ctx.save();
    ctx.globalAlpha = base;
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#f3e6cc';
    ctx.font = `italic ${size}px Georgia, serif`;
    ctx.fillText('Horizont událostí', left, y - size * 0.8);
    ctx.textAlign = 'right';
    ctx.font = `${size * 0.7}px Georgia, serif`;
    ctx.fillStyle = 'rgba(243,230,204,0.75)';
    ctx.fillText(phaseName(p), right, y - size * 0.8);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(243,230,204,0.22)';
    ctx.fillRect(left, y, right - left, 1);
    ctx.fillStyle = '#f3e6cc';
    ctx.fillRect(left, y, at(p) - left, 1.5);
    ctx.beginPath();
    ctx.arc(at(p), y + 0.5, 3.5, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#9fd4ff';
    for (const mark of book?.bookmarks ?? []) {
        ctx.beginPath();
        ctx.moveTo(at(mark), y - 6);
        ctx.lineTo(at(mark) + 3.5, y);
        ctx.lineTo(at(mark), y + 6);
        ctx.lineTo(at(mark) - 3.5, y);
        ctx.fill();
    }
    ctx.restore();
}

export default {
    id: 'event-horizon',
    name: 'Horizont událostí',
    icon: '🕳️',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    postProcess: { bloom: 0.42, vignette: 0.42, grain: 0.028, saturation: 1.06, contrast: 1.03 },

    init(api) {
        const s = api.state;
        s.halo = glowSprite(api, [140, 205, 255], 64);
        s.history = new Float32Array(HISTORY);
        s.historyWait = 0;
        s.clock = 14;
        s.voice = 0;
        s.twinkle = 0;
        s.waves = [];
        s.waveWait = 0;
    },

    render(ctx, api) {
        const s = api.state;
        const { width: w, height: h, bands, dt, book, colors } = api;
        const base = ctx.globalAlpha;
        const target = clamp(bands.voiceNorm || 0);
        s.voice += (target - s.voice) * Math.min(1, dt * (target > s.voice ? 14 : 5));
        s.twinkle = clamp(bands.highs || 0) * 0.7;
        s.clock += dt * (1 + s.voice * 0.35);

        s.historyWait += dt;
        while (s.historyWait >= HISTORY_STEP) {
            s.historyWait -= HISTORY_STEP;
            s.history.copyWithin(1, 0);
            s.history[0] = s.voice;
        }

        // Bez otevřené knihy (mikrofon, náhled) stojí loď na oběžné dráze
        const progress = book ? book.progress : 0.7;
        if (s.bookId !== (book?.id ?? '') || Math.abs(progress - s.p) > 0.25) {
            s.bookId = book?.id ?? '';
            s.p = progress;
        }
        s.p += (progress - s.p) * Math.min(1, dt * 0.8);
        const p = s.p;

        const r = renderer();
        if (r) {
            const scale = Math.min(1, Math.sqrt(RENDER_PIXELS / (w * h)));
            const rw = Math.round(w * scale), rh = Math.round(h * scale);
            paintHole(r, s, rw, rh, Math.round(p * DISTANCE_STEPS), colors);
            ctx.drawImage(r.canvas, 0, 0, w, h);
        } else {
            paintFallback(ctx, w, h, p);
        }

        s.waveWait -= dt;
        if (s.voice > 0.18 && s.waveWait <= 0) {
            s.waves.push({ age: 0, power: 0.35 + s.voice * 0.65 });
            s.waveWait = 0.42;
        }
        for (const wave of s.waves) wave.age += dt * lerp(0.75, 0.32, p);
        s.waves = s.waves.filter(wave => wave.age < 1);

        drawShip(ctx, api, s, base, p);
        drawLog(ctx, api, base, book, p);
        drawRoute(ctx, api, base, book, p);
        if (book) {
            titleCard(ctx, api, s, base, book.external ? book.title : `Kapitola ${book.chapterIndex + 1} z ${book.chapterCount}`,
                `loď urazila ${Math.round(book.progress * 100)} % cesty`, `${book.id}|${book.chapterIndex}`, { top: 0.12 });
        }
    }
};

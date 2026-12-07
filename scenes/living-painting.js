/**
 * Živý obraz — údolí s jezerem namalované kódem, s hloubkovou mapou (Aetheris Scene Plugin API v2).
 * Kamera se v obraze pomalu pohybuje (2,5D paralaxa), prstem ji lze natočit. Hlas rozsvěcí okna
 * a čeří vodu, ve vsi přibývají světla s postupem v knize a s kapitolou padá noc.
 *
 * Obraz tvoří jen dvě textury: barva a mapa (R hloubka, G voda, B pořadí rozsvícení). Shader o jeho
 * obsahu nic neví, takže stejně ožije i jiná malba s hloubkovou mapou.
 */
import { TAU, clamp, lerp, mix, rgb, smooth, rng, hashText, fbm, glowSprite, titleCard } from './scene-kit.js';
import { paintValley, FOCUS_DEPTH as FOCUS } from './valley-painting.js';

const PIXELS = 900 * 540;       // velikost malby
const OVERSCAN = 0.05;          // okraj, do kterého se kamera smí podívat
const REACH = 0.026;            // největší posun nejbližší vrstvy
const MAX_PAINTINGS = 3;

const VERTEX = `#version 300 es
void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uColor, uMap;
uniform vec2 uSize, uCam;
uniform float uZoom, uTime, uVoice, uNight, uLit;
out vec4 outColor;

const float FOCUS = ${FOCUS};
const int STEPS = 24;

float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

/** Hledá bod malby, který je z pootočené kamery vidět: od nejbližší hloubky k nejvzdálenější. */
vec2 look(vec2 p) {
    float step_ = 1.0 / float(STEPS);
    float h = 1.0;
    vec2 at = p - uCam * (h - FOCUS);
    float gap = texture(uMap, at).r - h;
    for (int i = 0; i < STEPS && gap < 0.0; i++) {
        h -= step_;
        at = p - uCam * (h - FOCUS);
        gap = texture(uMap, at).r - h;
    }
    // půlením se hrana dohledá přesně, jinak se na obrysech tvoří schody
    float low = h, high = min(1.0, h + step_);
    for (int i = 0; i < 5 && h < 1.0; i++) {
        float middle = 0.5 * (low + high);
        if (texture(uMap, p - uCam * (middle - FOCUS)).r >= middle) low = middle;
        else high = middle;
    }
    return p - uCam * (low - FOCUS);
}

void main() {
    vec2 screen = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) / uSize;
    vec2 p = (screen - 0.5) / uZoom + 0.5;
    vec2 at = look(p);
    vec4 map = texture(uMap, at);
    float water = map.g;
    if (water > 0.5) {
        float far = clamp((at.y - 0.55) * 2.6, 0.05, 1.0);      // u břehu jsou vlnky drobné
        float wave = sin(at.y * 520.0 / (0.35 + far) - uTime * 2.1 + sin(at.x * 23.0 + uTime * 0.4) * 2.0);
        wave += 0.6 * sin(at.y * 233.0 - uTime * 1.3 + at.x * 41.0);
        at.x += wave * far * (0.0016 + uVoice * 0.0048);
        at.y += wave * far * 0.0007;
    }
    vec3 color = texture(uColor, at).rgb;
    if (water > 0.5) {
        // třpytky: drobné vodorovné záblesky na náhodných místech
        vec2 grid = at * vec2(190.0, 420.0), cell = floor(grid), inside = fract(grid) - 0.5;
        float seed = hash(cell);
        float flash = pow(max(0.0, sin(uTime * (0.8 + seed * 2.2) + seed * 60.0)), 10.0);
        float glint = step(0.965, seed) * flash * smoothstep(0.5, 0.0, abs(inside.x)) * smoothstep(0.34, 0.0, abs(inside.y));
        color += vec3(1.0, 0.82, 0.55) * glint * (0.2 + uVoice * 0.8) * (0.35 + color.r);
    }

    // noc: barvy zchladnou a ztmavnou, na obloze vyjdou hvězdy
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    vec3 night = mix(vec3(luma), color, 0.55) * vec3(0.34, 0.44, 0.72);
    color = mix(color, night, uNight);
    if (map.r < 0.015) {
        vec2 grid = at * vec2(uSize.x / uSize.y, 1.0) * 120.0, cell = floor(grid);
        float seed = hash(cell), away = length(grid - cell - 0.5);
        float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + seed * 3.0) + seed * 40.0);
        if (seed > 0.965) color += vec3(0.85, 0.9, 1.0) * smoothstep(0.2, 0.0, away) * twinkle
                                   * uNight * (1.0 - smoothstep(0.25, 0.52, at.y)) * hash(cell.yx);
    }

    // světla: čím vyšší pořadí, tím později se v knize rozsvítí
    // pořadí se čte z jediného texelu; prolnutím na okrajích by vznikala cizí pořadí
    ivec2 texels = textureSize(uMap, 0);
    float order = texelFetch(uMap, clamp(ivec2(at * vec2(texels)), ivec2(0), texels - 1), 0).b;
    if (order > 0.015) {
        float on = smoothstep(order - 0.03, order + 0.01, uLit);
        float flicker = 0.9 + 0.1 * sin(uTime * 7.0 + order * 300.0) * sin(uTime * 2.3 + order * 90.0);
        color = mix(color, vec3(1.0, 0.74, 0.34) * (0.85 + uVoice * 0.55) * flicker, on);
    }
    color += (hash(gl_FragCoord.xy) - 0.5) / 190.0;
    outColor = vec4(color, 1.0);
}`;

function program(gl) {
    const result = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            console.warn('Živý obraz:', gl.getShaderInfoLog(shader));
            return null;
        }
        gl.attachShader(result, shader);
    }
    gl.linkProgram(result);
    return gl.getProgramParameter(result, gl.LINK_STATUS) ? result : null;
}

/** Jeden WebGL kontext pro živou scénu i náhledy; malby se drží v krátké mezipaměti. */
let shared;

function createRenderer() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
    if (!gl) return null;
    const painter = program(gl);
    if (!painter) return null;
    const cache = {};
    return { canvas, gl, painter, textures: new Map(), u: name => cache[name] ??= gl.getUniformLocation(painter, name) };
}

function renderer() {
    if (shared === undefined || shared?.gl.isContextLost()) shared = createRenderer();
    return shared;
}

function texture(gl, source) {
    const result = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, result);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, key, value);
    }
    return result;
}

function texturesFor(r, painting) {
    let entry = r.textures.get(painting);
    r.textures.delete(painting);
    entry ||= { color: texture(r.gl, painting.color), map: texture(r.gl, painting.map) };
    r.textures.set(painting, entry);
    while (r.textures.size > MAX_PAINTINGS) {
        const [old, textures] = r.textures.entries().next().value;
        r.gl.deleteTexture(textures.color);
        r.gl.deleteTexture(textures.map);
        r.textures.delete(old);
    }
    return entry;
}

function draw(r, s, w, h, cam, zoom, night, lit) {
    const { gl } = r;
    if (r.canvas.width !== w || r.canvas.height !== h) {
        r.canvas.width = w;
        r.canvas.height = h;
    }
    const textures = texturesFor(r, s.painting);
    gl.viewport(0, 0, w, h);
    gl.useProgram(r.painter);
    [textures.color, textures.map].forEach((item, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, item);
    });
    gl.uniform1i(r.u('uColor'), 0);
    gl.uniform1i(r.u('uMap'), 1);
    gl.uniform2f(r.u('uSize'), w, h);
    gl.uniform2f(r.u('uCam'), cam.x, cam.y);
    gl.uniform1f(r.u('uZoom'), zoom);
    gl.uniform1f(r.u('uTime'), s.clock);
    gl.uniform1f(r.u('uVoice'), s.voice);
    gl.uniform1f(r.u('uNight'), night);
    gl.uniform1f(r.u('uLit'), lit);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** Kam na obrazovce padne bod malby v dané hloubce. */
function project(w, h, cam, zoom, x, y, depth) {
    return {
        x: ((x + cam.x * (depth - FOCUS) - 0.5) * zoom + 0.5) * w,
        y: ((y + cam.y * (depth - FOCUS) - 0.5) * zoom + 0.5) * h
    };
}

/** Kamera: pomalé bloudění; pod prstem se natáčí za ním a po puštění se vrací. */
function moveCamera(s, dt, pointer, w, h) {
    const drift = {
        x: Math.sin(s.clock * 0.13) * 0.62 + Math.sin(s.clock * 0.047) * 0.3,
        y: Math.sin(s.clock * 0.089 + 1.7) * 0.34
    };
    const goal = pointer
        ? { x: clamp((pointer.x / w - 0.5) * 2.6, -1.25, 1.25), y: clamp((pointer.y / h - 0.5) * 2, -0.9, 0.9) }
        : drift;
    s.held = lerp(s.held, pointer ? 1 : 0, Math.min(1, dt * 2));
    const ease = Math.min(1, dt * (pointer ? 6 : 0.7 + (1 - s.held) * 1.2));
    s.look.x = lerp(s.look.x, goal.x, ease);
    s.look.y = lerp(s.look.y, goal.y, ease);
    return { x: s.look.x * REACH, y: s.look.y * REACH * 0.6 };
}

function paintingFor(s, api, id) {
    const { width: w, height: h } = api;
    const scale = Math.min(1.25, Math.sqrt(PIXELS / (w * h)));
    const pw = Math.round(w * scale), ph = Math.round(h * scale);
    const key = `${pw}x${ph}|${id}`;
    if (s.key !== key) {
        s.key = key;
        s.painting?.dispose();
        s.painting = paintValley(api, pw, ph, hashText(id || 'údolí'));
    }
    return s.painting;
}

function drawGlows(ctx, api, s, base, cam, zoom, lit) {
    const { width: w, height: h } = api;
    const unit = Math.min(w, h);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const light of s.painting.lights) {
        const on = smooth(light.order - 0.03, light.order + 0.01, lit);
        if (!on) continue;
        const at = project(w, h, cam, zoom, light.x, light.y, light.depth);
        const size = unit * light.size * (1 + s.voice * 0.7);
        ctx.globalAlpha = base * on * (0.2 + s.voice * 0.3);
        ctx.drawImage(s.glow, at.x - size, at.y - size, size * 2, size * 2);
        // odraz na hladině
        if (light.mirror) {
            const below = project(w, h, cam, zoom, light.x, light.mirror, light.depth);
            ctx.globalAlpha *= 0.55;
            ctx.drawImage(s.glow, below.x - size * 0.45, below.y - size * 1.6, size * 0.9, size * 3.2);
        }
    }
    ctx.restore();
}

/** Mlha a světlušky leží každá ve své hloubce, takže se s kamerou posouvají jako zbytek obrazu. */
function drawAir(ctx, api, s, base, cam, zoom, night) {
    const { width: w, height: h, dt } = api;
    ctx.save();
    s.painting.mists.forEach((mist, i) => {
        const x = ((i * 0.37 + s.clock * mist.speed) % 1.6) - 0.3;
        const at = project(w, h, cam, zoom, x, mist.y + Math.sin(s.clock * 0.2 + i) * 0.006, mist.depth);
        const wide = w * mist.width, tall = h * mist.height;
        ctx.globalAlpha = base * mist.alpha * (1 - night * 0.45);
        ctx.drawImage(s.mist, at.x - wide / 2, at.y - tall / 2, wide, tall);
    });
    ctx.globalCompositeOperation = 'lighter';
    for (const fly of s.flies) {
        fly.phase += dt * fly.pace * (1 + s.voice * 2.4);
        const x = fly.x + Math.sin(fly.phase * 0.7) * 0.03;
        const y = fly.y + Math.sin(fly.phase * 1.1 + fly.x * 20) * 0.022 - s.voice * 0.015 * fly.depth;
        const at = project(w, h, cam, zoom, x, y, fly.depth);
        const glow = 0.5 + 0.5 * Math.sin(fly.phase * 2.1);
        const size = Math.min(w, h) * 0.012 * fly.depth * (1 + s.voice);
        ctx.globalAlpha = base * clamp((0.15 + night * 0.65 + s.voice * 0.45) * glow);
        ctx.drawImage(s.spark, at.x - size, at.y - size, size * 2, size * 2);
    }
    ctx.restore();
}

export default {
    id: 'living-painting',
    name: 'Živý obraz',
    icon: '🖼️',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    touch: true,
    postProcess: { bloom: 0.36, vignette: 0.36, grain: 0.03, saturation: 1.06, contrast: 1.03 },

    init(api) {
        const s = api.state;
        s.clock = 6;
        s.voice = 0;
        s.held = 0;
        s.look = { x: 0, y: 0 };
        s.key = '';
        s.glow = glowSprite(api, [255, 176, 82], 96);
        s.spark = glowSprite(api, [220, 255, 150], 48);
        const mist = api.createLayer(256, 64);
        const image = mist.ctx.createImageData(256, 64);
        for (let y = 0; y < 64; y++) {
            for (let x = 0; x < 256; x++) {
                const edge = Math.sin(x / 255 * Math.PI) * Math.sin(y / 63 * Math.PI);
                const i = (y * 256 + x) * 4;
                image.data.set([196, 190, 222, 255 * edge * edge * clamp(fbm(x / 34, y / 15, 4) * 1.7 - 0.25)], i);
            }
        }
        mist.ctx.putImageData(image, 0, 0);
        s.mist = mist.canvas;
        const random = rng(41);
        s.flies = Array.from({ length: 34 }, () => ({
            x: random(), y: 0.66 + random() * 0.3, depth: 0.6 + random() * 0.4,
            phase: random() * TAU, pace: 0.35 + random() * 0.65
        }));
    },

    render(ctx, api) {
        const s = api.state;
        const { width: w, height: h, bands, book, journey } = api;
        const base = ctx.globalAlpha;
        const dt = Math.min(api.dt, 0.05);
        const target = clamp(bands.voiceNorm || 0);
        s.voice = lerp(s.voice, target, Math.min(1, dt * (target > s.voice ? 12 : 3.5)));
        s.clock += dt;

        paintingFor(s, api, book?.id ?? '');
        const night = smooth(0.05, 0.95, journey ?? 0.3) * 0.88;
        // bez knihy svítí zhruba půlka vsi; hlas přidá pár oken navíc
        const lit = clamp((book ? 0.12 + book.progress * 0.8 : 0.55) + s.voice * 0.12);
        const cam = moveCamera(s, dt, api.pointer, w, h);
        const zoom = 1 + OVERSCAN * 2 + Math.sin(s.clock * 0.061) * 0.018 + s.voice * 0.006;

        const r = renderer();
        if (r) {
            const scale = Math.min(1.25, Math.sqrt(PIXELS / (w * h)));
            draw(r, s, Math.round(w * scale), Math.round(h * scale), cam, zoom, night, lit);
            ctx.drawImage(r.canvas, 0, 0, w, h);
        } else {
            const margin = (zoom - 1) / 2;
            ctx.drawImage(s.painting.color, -w * margin, -h * margin, w * zoom, h * zoom);
        }
        drawGlows(ctx, api, s, base, cam, zoom, lit);
        drawAir(ctx, api, s, base, cam, zoom, night);

        if (book) {
            const title = book.external ? book.title : `Kapitola ${book.chapterIndex + 1} z ${book.chapterCount}`;
            const subtitle = book.progress > 0.9 ? 'ves už skoro celá svítí' : 've vsi přibývají světla';
            titleCard(ctx, api, s, base, title, subtitle, `${book.id}|${book.chapterIndex}`, { top: 0.12 });
        }
    }
};

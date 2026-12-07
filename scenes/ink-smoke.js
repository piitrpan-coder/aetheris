/**
 * Inkoust a kouř — hlas vypravěče vpouští do temné vody barvu (Aetheris Scene Plugin API v2).
 * Skutečná simulace proudění na grafické kartě: z hlavního pramene stoupá inkoust podle hlasu,
 * slabiky vyfukují víry a prstem se dá proudem pohnout (`touch`, `api.pointer`).
 * S postupem v kapitole se barvy posouvají od teplých k chladným.
 */
import { TAU, clamp, lerp, mix, rng, hashText, glowSprite, titleCard } from './scene-kit.js';

const RENDER_PIXELS = 820 * 490;    // kouř je měkký, plné rozlišení nepotřebuje
const SIM_SHORT = 128;              // mřížka proudění (kratší strana)
const DYE_SHORT = 384;              // mřížka barvy (kratší strana)
const PRESSURE_STEPS = 18;
const WARMUP_STEPS = 70;            // aby scéna (i její náhled) nezačínala prázdnou tmou
const MAX_FLUIDS = 3;               // živá scéna, prolínání a náhled

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    vUv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const head = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uTexel;
`;

const SHADERS = {
    advect: `${head}
uniform sampler2D uVelocity, uSource;
uniform vec2 uSimTexel;
uniform float uDt, uFade, uTopFade;
void main() {
    vec2 from = vUv - uDt * texture(uVelocity, vUv).xy * uSimTexel;
    float fade = uFade + uTopFade * smoothstep(0.82, 1.0, vUv.y);
    // shora dovnitř nic nepřitéká, jinak by se barva z okraje rozmazávala v pruzích
    float inside = uTopFade > 0.0 ? 1.0 - step(1.0, from.y) : 1.0;
    outColor = texture(uSource, from) * inside / (1.0 + fade * uDt);
}`,
    splat: `${head}
uniform vec2 uPoint;
uniform vec3 uValue;
uniform float uRadius, uAspect;
void main() {
    vec2 d = vUv - uPoint;
    d.x *= uAspect;
    outColor = vec4(uValue * exp(-dot(d, d) / (uRadius * uRadius)), 0.0);
}`,
    curl: `${head}
uniform sampler2D uVelocity;
void main() {
    float l = texture(uVelocity, vUv - vec2(uTexel.x, 0)).y;
    float r = texture(uVelocity, vUv + vec2(uTexel.x, 0)).y;
    float b = texture(uVelocity, vUv - vec2(0, uTexel.y)).x;
    float t = texture(uVelocity, vUv + vec2(0, uTexel.y)).x;
    outColor = vec4(0.5 * (r - l - t + b), 0, 0, 1);
}`,
    force: `${head}
uniform sampler2D uVelocity, uCurl, uDye;
uniform float uDt, uSwirl, uLift;
void main() {
    float l = abs(texture(uCurl, vUv - vec2(uTexel.x, 0)).x);
    float r = abs(texture(uCurl, vUv + vec2(uTexel.x, 0)).x);
    float b = abs(texture(uCurl, vUv - vec2(0, uTexel.y)).x);
    float t = abs(texture(uCurl, vUv + vec2(0, uTexel.y)).x);
    float c = texture(uCurl, vUv).x;
    vec2 push = 0.5 * vec2(t - b, l - r);
    push /= length(push) + 0.0001;
    vec2 v = texture(uVelocity, vUv).xy + push * uSwirl * c * uDt;
    v.y += dot(texture(uDye, vUv).rgb, vec3(0.333)) * uLift * uDt;
    outColor = vec4(clamp(v, -600.0, 600.0), 0, 1);
}`,
    divergence: `${head}
uniform sampler2D uVelocity;
void main() {
    vec2 c = texture(uVelocity, vUv).xy;
    float l = vUv.x - uTexel.x < 0.0 ? -c.x : texture(uVelocity, vUv - vec2(uTexel.x, 0)).x;
    float r = vUv.x + uTexel.x > 1.0 ? -c.x : texture(uVelocity, vUv + vec2(uTexel.x, 0)).x;
    float b = vUv.y - uTexel.y < 0.0 ? -c.y : texture(uVelocity, vUv - vec2(0, uTexel.y)).y;
    float t = texture(uVelocity, vUv + vec2(0, uTexel.y)).y;     // nahoře smí kouř odejít
    outColor = vec4(0.5 * (r - l + t - b), 0, 0, 1);
}`,
    pressure: `${head}
uniform sampler2D uPressure, uDivergence;
void main() {
    float l = texture(uPressure, vUv - vec2(uTexel.x, 0)).x;
    float r = texture(uPressure, vUv + vec2(uTexel.x, 0)).x;
    float b = texture(uPressure, vUv - vec2(0, uTexel.y)).x;
    float t = vUv.y + uTexel.y > 1.0 ? 0.0 : texture(uPressure, vUv + vec2(0, uTexel.y)).x;
    outColor = vec4((l + r + b + t - texture(uDivergence, vUv).x) * 0.25, 0, 0, 1);
}`,
    gradient: `${head}
uniform sampler2D uPressure, uVelocity;
void main() {
    float l = texture(uPressure, vUv - vec2(uTexel.x, 0)).x;
    float r = texture(uPressure, vUv + vec2(uTexel.x, 0)).x;
    float b = texture(uPressure, vUv - vec2(0, uTexel.y)).x;
    float t = vUv.y + uTexel.y > 1.0 ? 0.0 : texture(uPressure, vUv + vec2(0, uTexel.y)).x;
    outColor = vec4(texture(uVelocity, vUv).xy - 0.5 * vec2(r - l, t - b), 0, 1);
}`,
    show: `${head}
uniform sampler2D uDye;
uniform vec3 uDeep, uHaze;
uniform float uTime, uGlow;
float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
void main() {
    vec3 dye = texture(uDye, vUv).rgb;
    // hustota se chová jako reliéf osvětlený shora zleva, díky tomu má kouř objem
    vec3 unit = vec3(0.333);
    float dx = dot(texture(uDye, vUv + vec2(uTexel.x * 2.0, 0)).rgb - texture(uDye, vUv - vec2(uTexel.x * 2.0, 0)).rgb, unit);
    float dy = dot(texture(uDye, vUv + vec2(0, uTexel.y * 2.0)).rgb - texture(uDye, vUv - vec2(0, uTexel.y * 2.0)).rgb, unit);
    vec3 normal = normalize(vec3(-dx, -dy, 0.42));
    float lit = 0.72 + 0.5 * max(dot(normal, normalize(vec3(-0.45, 0.65, 0.62))), 0.0);
    float amount = dot(dye, unit);
    vec3 ink = (1.0 - exp(-dye * 2.1 * uGlow)) * lit;
    ink += pow(max(amount - 0.75, 0.0), 1.6) * 0.16;          // žhavá jádra
    vec3 back = mix(uDeep, uHaze, pow(max(0.0, 1.0 - length((vUv - vec2(0.5, 0.16)) * vec2(1.1, 1.25))), 2.0));
    vec3 color = back * (1.0 - clamp(amount * 0.8, 0.0, 1.0)) + ink;
    color += (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) / 160.0;   // proti pruhům v přechodech
    outColor = vec4(color, 1.0);
}`
};

function program(gl, fragment) {
    const result = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            console.warn('Inkoust a kouř:', gl.getShaderInfoLog(shader));
            return null;
        }
        gl.attachShader(result, shader);
    }
    gl.linkProgram(result);
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) return null;
    const cache = {};
    return { id: result, u: name => cache[name] ??= gl.getUniformLocation(result, name) };
}

/** Jeden WebGL kontext pro živou scénu i náhledy; každá kopie scény má v něm vlastní tekutinu. */
let shared;

function createRenderer() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
    const programs = {};
    for (const [name, source] of Object.entries(SHADERS)) {
        programs[name] = program(gl, source);
        if (!programs[name]) return null;
    }
    return { canvas, gl, programs, fluids: new Map() };
}

function renderer() {
    if (shared === undefined || shared?.gl.isContextLost()) shared = createRenderer();
    return shared;
}

function target(gl, w, h) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, key, value);
    }
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, frame, w, h };
}

const pair = (gl, w, h) => ({ read: target(gl, w, h), write: target(gl, w, h), swap() { [this.read, this.write] = [this.write, this.read]; } });

function grid(short, w, h) {
    const long = Math.round(short * Math.max(w, h) / Math.min(w, h));
    return w >= h ? [long, short] : [short, long];
}

function createFluid(gl, w, h) {
    const [sw, sh] = grid(SIM_SHORT, w, h), [dw, dh] = grid(DYE_SHORT, w, h);
    return {
        key: `${w}x${h}`, aspect: w / h,
        velocity: pair(gl, sw, sh), pressure: pair(gl, sw, sh), dye: pair(gl, dw, dh),
        curl: target(gl, sw, sh), divergence: target(gl, sw, sh)
    };
}

function deleteFluid(gl, fluid) {
    for (const item of [fluid.velocity.read, fluid.velocity.write, fluid.pressure.read, fluid.pressure.write,
        fluid.dye.read, fluid.dye.write, fluid.curl, fluid.divergence]) {
        gl.deleteTexture(item.texture);
        gl.deleteFramebuffer(item.frame);
    }
}

/** Tekutina dané kopie scény; nejdéle nepoužitá se uvolní (náhledy se samy neuklízejí). */
function fluidFor(r, owner, w, h) {
    let fluid = r.fluids.get(owner);
    r.fluids.delete(owner);
    if (fluid && fluid.key !== `${w}x${h}`) {
        deleteFluid(r.gl, fluid);
        fluid = null;
    }
    const fresh = !fluid;
    fluid ||= createFluid(r.gl, w, h);
    r.fluids.set(owner, fluid);
    while (r.fluids.size > MAX_FLUIDS) {
        const [oldOwner, old] = r.fluids.entries().next().value;
        deleteFluid(r.gl, old);
        r.fluids.delete(oldOwner);
    }
    return { fluid, fresh };
}

/** Jeden průchod shaderem do cíle (null = obraz). */
function pass(r, name, out, textures, values) {
    const { gl } = r;
    const p = r.programs[name];
    gl.useProgram(p.id);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.frame : null);
    gl.viewport(0, 0, out ? out.w : r.canvas.width, out ? out.h : r.canvas.height);
    Object.entries(textures).forEach(([uniform, source], unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, source.texture);
        gl.uniform1i(p.u(uniform), unit);
    });
    for (const [uniform, value] of Object.entries(values)) {
        if (typeof value === 'number') gl.uniform1f(p.u(uniform), value);
        else if (value.length === 2) gl.uniform2f(p.u(uniform), value[0], value[1]);
        else gl.uniform3f(p.u(uniform), value[0], value[1], value[2]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** Přidá do pole skvrnu: rychlost (texely za sekundu) nebo barvu. */
function splat(r, fluid, field, x, y, value, radius) {
    const { gl } = r;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    pass(r, 'splat', fluid[field].read, {}, { uPoint: [x, y], uValue: value, uRadius: radius, uAspect: fluid.aspect });
    gl.disable(gl.BLEND);
}

function step(r, fluid, dt) {
    const { velocity, pressure, dye, curl, divergence } = fluid;
    const texel = [1 / velocity.read.w, 1 / velocity.read.h];
    pass(r, 'curl', curl, { uVelocity: velocity.read }, { uTexel: texel });
    pass(r, 'force', velocity.write, { uVelocity: velocity.read, uCurl: curl, uDye: dye.read }, { uTexel: texel, uDt: dt, uSwirl: 22, uLift: 34 });
    velocity.swap();
    pass(r, 'divergence', divergence, { uVelocity: velocity.read }, { uTexel: texel });
    for (let i = 0; i < PRESSURE_STEPS; i++) {
        pass(r, 'pressure', pressure.write, { uPressure: pressure.read, uDivergence: divergence }, { uTexel: texel });
        pressure.swap();
    }
    pass(r, 'gradient', velocity.write, { uPressure: pressure.read, uVelocity: velocity.read }, { uTexel: texel });
    velocity.swap();
    pass(r, 'advect', velocity.write, { uVelocity: velocity.read, uSource: velocity.read }, { uSimTexel: texel, uDt: dt, uFade: 0.7, uTopFade: 0 });
    velocity.swap();
    pass(r, 'advect', dye.write, { uVelocity: velocity.read, uSource: dye.read }, { uSimTexel: texel, uDt: dt, uFade: 0.24, uTopFade: 1.6 });
    dye.swap();
}

/** Tři inkousty podle palety; ke konci kapitoly chladnou. */
function inks(colors, journey) {
    const cool = journey === null ? 0 : clamp(journey);
    // inkousty sytější než paleta, jinak se smíchají do šeda
    const unit = c => {
        const top = Math.max(60, ...c), floor = Math.min(...c) * 0.72;
        return c.map(v => Math.max(0, v - floor) / (top - floor));
    };
    const base = [colors.c1, colors.c2, colors.c3].map(unit);
    const night = [[0.25, 0.45, 1], [0.15, 0.9, 0.85], [0.6, 0.35, 1]];
    return base.map((c, i) => mix(c, night[i], cool * 0.65));
}

/** Prameny inkoustu: hlavní stoupá podle hlasu, dva boční jen přidýchávají. */
function pour(r, fluid, s, dt, voice, speech, beat, colors, journey) {
    const palette = inks(colors, journey);
    const t = s.clock;
    const scale = velocityScale(fluid);
    const ink = (c, k) => c.map(v => v * k);
    const hue = (t * 0.11) % 3;
    const from = palette[hue | 0], to = palette[((hue | 0) + 1) % 3];
    const main = mix(from, to, clamp((hue % 1) * 2.5 - 1.5));   // barva drží a pak se rychle přelije
    const strength = 0.3 + voice * 2.1;

    const x = 0.5 + Math.sin(t * 0.37) * 0.07 + Math.sin(t * 0.91) * 0.03;
    const lean = Math.sin(t * 1.7) * 0.3 + Math.sin(t * 0.53) * 0.2;
    const speed = (150 + voice * 480) * scale;
    splat(r, fluid, 'velocity', x, 0.14, [lean * speed * dt * 4, speed * dt * 5, 0], 0.055);
    splat(r, fluid, 'dye', x, 0.115, ink(main, strength * dt * 6), 0.03 + voice * 0.024);

    [[0.17, 1], [0.83, -1]].forEach(([sideX, dir], i) => {
        const y = 0.34 + Math.sin(t * 0.23 + i * 2.4) * 0.13;
        const breath = 0.12 + speech * 0.55 * (0.5 + 0.5 * Math.sin(t * 0.8 + i * Math.PI));
        const push = (45 + speech * 130) * scale * dt * 4;
        splat(r, fluid, 'velocity', sideX, y, [dir * push, push * 0.3 * Math.sin(t * 0.6 + i), 0], 0.045);
        splat(r, fluid, 'dye', sideX, y, ink(palette[(i + 1 + (hue | 0)) % 3], breath * dt * 4), 0.022);
    });

    s.puffWait -= dt;
    // mluvené slovo mívá málo výrazných úderů, souvislá řeč proto vyfukuje i sama
    if (s.puffWait <= 0 && (beat || (speech > 0.35 && voice > 0.3 && s.puffWait < -1.1))) {
        // slabika vyfoukne dvojici protiběžných vírů
        s.puffWait = 0.35;
        const px = 0.14 + s.random() * 0.72, py = 0.28 + s.random() * 0.4;
        const power = (90 + voice * 220) * scale;
        for (const side of [-1, 1]) {
            splat(r, fluid, 'velocity', px + side * 0.03 / Math.max(1, fluid.aspect), py, [side * power * 0.55, power, 0], 0.03);
        }
        splat(r, fluid, 'dye', px, py, ink(palette[(s.random() * 3) | 0], 0.45 + voice * 0.65), 0.034);
    }
}

/** Rychlosti jsou v texelech; na výšku má obraz víc řádků, tak se přepočítají podle výšky. */
const velocityScale = fluid => fluid.velocity.read.h / 128;

/** Prst: tah rozhrne proud a nechá za sebou světlou stopu, přidržení rozfoukne kruh. */
function stir(r, fluid, s, dt, pointer, w, h, colors) {
    if (!pointer) {
        s.finger = null;
        return;
    }
    const x = pointer.x / w, y = 1 - pointer.y / h;
    const last = s.finger ?? { x, y, age: 0 };
    const dx = x - last.x, dy = y - last.y;
    const moved = Math.hypot(dx * fluid.aspect, dy);
    const light = mix(inks(colors, null)[1], [1, 1, 1], 0.35);
    if (moved > 0.002) {
        // delší tah se rozdělí na body, aby stopa nebyla přerušovaná
        const parts = Math.min(8, Math.ceil(moved / 0.02));
        const gain = 0.35 / Math.max(dt, 0.016) / parts;
        const vx = clamp(dx * fluid.velocity.read.w * gain, -450, 450);
        const vy = clamp(dy * fluid.velocity.read.h * gain, -450, 450);
        for (let i = 1; i <= parts; i++) {
            const px = last.x + dx * i / parts, py = last.y + dy * i / parts;
            splat(r, fluid, 'velocity', px, py, [vx, vy, 0], 0.045);
            splat(r, fluid, 'dye', px, py, light.map(v => v * 0.34), 0.018);
        }
    } else {
        const angle = last.age * 9;
        for (const turn of [0, TAU / 3, TAU * 2 / 3]) {
            const ox = Math.cos(angle + turn), oy = Math.sin(angle + turn);
            splat(r, fluid, 'velocity', x + ox * 0.025 / fluid.aspect, y + oy * 0.025, [ox * 900 * dt, oy * 900 * dt, 0], 0.022);
        }
        splat(r, fluid, 'dye', x, y, light.map(v => v * dt * 1.6), 0.022);
    }
    s.finger = { x, y, age: last.age + dt };
}

function show(r, fluid, s, colors) {
    const dark = (c, k) => c.map(v => v / 255 * k);
    pass(r, 'show', null, { uDye: fluid.dye.read }, {
        uTexel: [1 / fluid.dye.read.w, 1 / fluid.dye.read.h],
        uDeep: dark(colors.bg, 0.8), uHaze: dark(colors.skyMid, 0.5),
        uTime: s.clock, uGlow: 1 + s.voice * 0.18
    });
}

/** Bez WebGL2 aspoň pomalu stoupající barevná oblaka. */
function paintFallback(ctx, api, s) {
    const { width: w, height: h, colors } = api;
    ctx.fillStyle = `rgb(${colors.bg.map(v => v | 0).join(',')})`;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 18; i++) {
        const rise = (s.clock * 0.05 + i / 18) % 1;
        const size = Math.min(w, h) * (0.12 + rise * 0.3) * (1 + s.voice * 0.4);
        ctx.globalAlpha = Math.sin(rise * Math.PI) * (0.14 + s.voice * 0.2);
        ctx.drawImage(s.blobs[i % 3], w * (0.5 + Math.sin(i * 2.1 + s.clock * 0.2) * 0.25 * rise) - size, h * (0.95 - rise) - size, size * 2, size * 2);
    }
    ctx.restore();
}

export default {
    id: 'ink-smoke',
    name: 'Inkoust a kouř',
    icon: '🖋️',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    touch: true,
    postProcess: { bloom: 0.32, vignette: 0.38, grain: 0.022, saturation: 1.08, contrast: 1.03 },

    init(api) {
        const s = api.state;
        s.clock = 3;
        s.voice = 0;
        s.speech = 0;
        s.puffWait = 0;
        s.finger = null;
        s.bookId = null;
        s.random = rng(7);
        s.blobs = ['c1', 'c2', 'c3'].map(key => glowSprite(api, api.colors[key], 96));
    },

    render(ctx, api) {
        const s = api.state;
        const { width: w, height: h, bands, book, colors, journey } = api;
        const base = ctx.globalAlpha;
        const dt = Math.min(api.dt, 1 / 30);
        const target = clamp(bands.voiceNorm || 0);
        s.voice = lerp(s.voice, target, Math.min(1, dt * (target > s.voice ? 16 : 6)));
        s.speech = lerp(s.speech, clamp(bands.speechPresence || 0), Math.min(1, dt * 3));
        if (s.bookId !== (book?.id ?? '')) {
            s.bookId = book?.id ?? '';
            s.random = rng(hashText(s.bookId) || 7);
        }

        const r = renderer();
        if (r) {
            const scale = Math.min(1, Math.sqrt(RENDER_PIXELS / (w * h)));
            const rw = Math.round(w * scale), rh = Math.round(h * scale);
            if (r.canvas.width !== rw || r.canvas.height !== rh) {
                r.canvas.width = rw;
                r.canvas.height = rh;
            }
            const { fluid, fresh } = fluidFor(r, s, rw, rh);
            if (fresh) {
                for (let i = 0; i < WARMUP_STEPS; i++) {
                    s.clock += 1 / 30;
                    const voice = 0.25 + 0.3 * Math.max(0, Math.sin(i * 0.37));
                    pour(r, fluid, s, 1 / 30, voice, 0.6, i % 17 === 5, colors, journey);
                    step(r, fluid, 1 / 30);
                }
            }
            s.clock += dt;
            pour(r, fluid, s, dt, s.voice, s.speech, api.isBeat, colors, journey);
            stir(r, fluid, s, dt, api.pointer, w, h, colors);
            step(r, fluid, dt);
            show(r, fluid, s, colors);
            ctx.drawImage(r.canvas, 0, 0, w, h);
        } else {
            s.clock += dt;
            paintFallback(ctx, api, s);
        }

        if (book) {
            const title = book.external ? book.title : `Kapitola ${book.chapterIndex + 1} z ${book.chapterCount}`;
            titleCard(ctx, api, s, base, title, 'hlas píše do tmy', `${book.id}|${book.chapterIndex}`, { top: 0.12 });
        }
    },

    dispose(api) {
        const fluid = shared?.fluids.get(api.state);
        if (!fluid) return;
        deleteFluid(shared.gl, fluid);
        shared.fluids.delete(api.state);
    }
};

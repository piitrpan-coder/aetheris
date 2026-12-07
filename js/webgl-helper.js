/**
 * Aetheris Scene Plugin API v2 — WebGL2 Runtime & Post-Processing Helper
 * - Poskytuje lehký `api.gl` pro vlastní GLSL shadery (`renderer: 'webgl2'`).
 * - Poskytuje rychlý 60fps post-processing pass (bloom, filmová viněta, jemné zrno, color grading)
 *   nad 2D Canvasem (hybridní režim) s automatickým fallbackem na čistý 2D Canvas.
 */

const FULLSCREEN_VERT = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
}
`;

const POST_PROCESS_FRAG = `#version 300 es
precision mediump float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_sceneTex;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_bloom;
uniform float u_vignette;
uniform float u_grain;
uniform float u_saturation;
uniform float u_contrast;
uniform vec3 u_grade;
uniform float u_sunRays;
uniform vec2 u_lightPos;

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

void main() {
    vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
    vec3 base = texture(u_sceneTex, uv).rgb;

    // 1. Lehký 1-pass cross bloom na jasných detailech (mince, hvězdy, slunce)
    if (u_bloom > 0.001) {
        vec2 texel = 1.0 / max(u_resolution, vec2(1.0));
        vec2 r1 = texel * 2.5;
        vec2 r2 = texel * 6.0;
        vec3 acc = vec3(0.0);
        acc += max(texture(u_sceneTex, uv + vec2(r1.x, 0.0)).rgb - 0.58, 0.0);
        acc += max(texture(u_sceneTex, uv - vec2(r1.x, 0.0)).rgb - 0.58, 0.0);
        acc += max(texture(u_sceneTex, uv + vec2(0.0, r1.y)).rgb - 0.58, 0.0);
        acc += max(texture(u_sceneTex, uv - vec2(0.0, r1.y)).rgb - 0.58, 0.0);
        acc += max(texture(u_sceneTex, uv + vec2(r2.x, r2.y)).rgb - 0.62, 0.0) * 0.7;
        acc += max(texture(u_sceneTex, uv + vec2(-r2.x, r2.y)).rgb - 0.62, 0.0) * 0.7;
        acc += max(texture(u_sceneTex, uv + vec2(r2.x, -r2.y)).rgb - 0.62, 0.0) * 0.7;
        acc += max(texture(u_sceneTex, uv + vec2(-r2.x, -r2.y)).rgb - 0.62, 0.0) * 0.7;
        base += (acc / 6.8) * u_bloom * 1.45;
    }

    // 2. Volitelné jemné světelné paprsky ze směru slunce/měsíce
    if (u_sunRays > 0.001) {
        vec2 delta = (uv - u_lightPos) * 0.065;
        vec2 sampleUv = uv;
        vec3 rayAcc = vec3(0.0);
        for (int i = 0; i < 5; i++) {
            sampleUv -= delta;
            vec3 s = texture(u_sceneTex, clamp(sampleUv, 0.0, 1.0)).rgb;
            rayAcc += max(s - 0.65, 0.0);
        }
        base += (rayAcc * 0.2) * u_sunRays;
    }

    // 3. Filmový color grading, saturace a kontrast
    base *= u_grade;
    float luma = dot(base, vec3(0.299, 0.587, 0.114));
    base = mix(vec3(luma), base, u_saturation);
    base = (base - 0.5) * u_contrast + 0.5;

    // 4. Filmová viněta
    if (u_vignette > 0.001) {
        vec2 d = v_uv - 0.5;
        float vig = smoothstep(0.86, 0.24, dot(d, d) * 1.45);
        base *= mix(1.0, vig, u_vignette);
    }

    // 5. Jemné filmové zrno
    if (u_grain > 0.001) {
        float n = hash12(gl_FragCoord.xy + fract(u_time) * 137.0) - 0.5;
        base += n * u_grain;
    }

    outColor = vec4(clamp(base, 0.0, 1.0), 1.0);
}
`;

export class WebGL2Runtime {
    constructor(glCanvas) {
        this.canvas = glCanvas;
        this.gl = null;
        this.available = false;
        this.emptyVao = null;
        this.postProgram = null;
        this.postUniforms = null;
        this.sourceTexture = null;
        this.active = false;

        if (!glCanvas) return;

        try {
            const gl = glCanvas.getContext('webgl2', {
                alpha: false,
                antialias: false,
                depth: false,
                stencil: false,
                powerPreference: 'high-performance',
                preserveDrawingBuffer: false
            });
            if (!gl) return;

            this.gl = gl;
            this.available = true;
            this.emptyVao = gl.createVertexArray();
            this.initPostProcessor();
        } catch (err) {
            console.warn('WebGL2 není dostupné, používám 2D Canvas fallback:', err);
            this.available = false;
        }
    }

    initPostProcessor() {
        const gl = this.gl;
        if (!gl) return;
        this.postProgram = this.createProgram(FULLSCREEN_VERT, POST_PROCESS_FRAG);
        this.postUniforms = {
            u_sceneTex: gl.getUniformLocation(this.postProgram, 'u_sceneTex'),
            u_resolution: gl.getUniformLocation(this.postProgram, 'u_resolution'),
            u_time: gl.getUniformLocation(this.postProgram, 'u_time'),
            u_bloom: gl.getUniformLocation(this.postProgram, 'u_bloom'),
            u_vignette: gl.getUniformLocation(this.postProgram, 'u_vignette'),
            u_grain: gl.getUniformLocation(this.postProgram, 'u_grain'),
            u_saturation: gl.getUniformLocation(this.postProgram, 'u_saturation'),
            u_contrast: gl.getUniformLocation(this.postProgram, 'u_contrast'),
            u_grade: gl.getUniformLocation(this.postProgram, 'u_grade'),
            u_sunRays: gl.getUniformLocation(this.postProgram, 'u_sunRays'),
            u_lightPos: gl.getUniformLocation(this.postProgram, 'u_lightPos')
        };

        this.sourceTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.bindTexture(gl.TEXTURE_2D, null);
    }

    setVisible(visible) {
        if (!this.canvas) return;
        const show = Boolean(visible && this.available);
        if (this.active !== show) {
            this.active = show;
            this.canvas.classList?.toggle('is-hidden', !show);   // OffscreenCanvas třídy nemá
        }
    }

    resize(pixelWidth, pixelHeight) {
        if (!this.available || !this.canvas) return;
        const w = Math.max(1, Math.floor(pixelWidth));
        const h = Math.max(1, Math.floor(pixelHeight));
        if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
        }
        this.gl.viewport(0, 0, w, h);
    }

    compileShader(type, source) {
        const gl = this.gl;
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const log = gl.getShaderInfoLog(shader) || 'Neznámá chyba kompilace shaderu';
            gl.deleteShader(shader);
            throw new Error(log);
        }
        return shader;
    }

    createProgram(vertSource, fragSource) {
        const gl = this.gl;
        const vert = this.compileShader(gl.VERTEX_SHADER, vertSource || FULLSCREEN_VERT);
        const frag = this.compileShader(gl.FRAGMENT_SHADER, fragSource);
        const program = gl.createProgram();
        gl.attachShader(program, vert);
        gl.attachShader(program, frag);
        gl.linkProgram(program);
        gl.deleteShader(vert);
        gl.deleteShader(frag);

        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const log = gl.getProgramInfoLog(program) || 'Chyba linkování GLSL programu';
            gl.deleteProgram(program);
            throw new Error(log);
        }
        return program;
    }

    createTextureFromSource(source) {
        const gl = this.gl;
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.bindTexture(gl.TEXTURE_2D, null);
        return tex;
    }

    /**
     * Vytvoří objekt `api.gl` předávaný WebGL2 scénám.
     */
    createSceneGlApi(getStandardUniforms) {
        const gl = this.gl;
        const self = this;

        return {
            FULLSCREEN_VERT,
            createProgram(vertSrc, fragSrc) {
                return self.createProgram(vertSrc, fragSrc);
            },
            createTexture(source) {
                return self.createTextureFromSource(source);
            },
            deleteProgram(prog) {
                if (prog && gl) gl.deleteProgram(prog);
            },
            deleteTexture(tex) {
                if (tex && gl) gl.deleteTexture(tex);
            },
            drawQuad(program, customUniforms = null) {
                if (!gl || !program) return;
                gl.useProgram(program);
                gl.bindVertexArray(self.emptyVao);

                const std = getStandardUniforms();
                const set1f = (name, val) => {
                    const loc = gl.getUniformLocation(program, name);
                    if (loc !== null) gl.uniform1f(loc, val);
                };
                const set2f = (name, a, b) => {
                    const loc = gl.getUniformLocation(program, name);
                    if (loc !== null) gl.uniform2f(loc, a, b);
                };

                set1f('u_time', std.u_time);
                set2f('u_resolution', std.u_resolution[0], std.u_resolution[1]);
                set1f('u_voiceNorm', std.u_voiceNorm);
                set1f('u_speechPresence', std.u_speechPresence);
                set1f('u_bass', std.u_bass);
                set1f('u_mids', std.u_mids);
                set1f('u_highs', std.u_highs);
                set1f('u_beat', std.u_beat);

                if (customUniforms) {
                    let texUnit = 0;
                    for (const key in customUniforms) {
                        const loc = gl.getUniformLocation(program, key);
                        if (loc === null) continue;
                        const val = customUniforms[key];
                        if (typeof val === 'number') {
                            gl.uniform1f(loc, val);
                        } else if (Array.isArray(val)) {
                            if (val.length === 2) gl.uniform2f(loc, val[0], val[1]);
                            else if (val.length === 3) gl.uniform3f(loc, val[0], val[1], val[2]);
                            else if (val.length === 4) gl.uniform4f(loc, val[0], val[1], val[2], val[3]);
                        } else if (val instanceof WebGLTexture) {
                            gl.activeTexture(gl.TEXTURE0 + texUnit);
                            gl.bindTexture(gl.TEXTURE_2D, val);
                            gl.uniform1i(loc, texUnit);
                            texUnit++;
                        }
                    }
                }

                gl.drawArrays(gl.TRIANGLES, 0, 3);
                gl.bindVertexArray(null);
            }
        };
    }

    /**
     * Spustí post-processing shader nad 2D canvasem (bloom, viněta, zrno, color grading, paprsky).
     */
    renderPostProcess(sourceCanvas, time, config = {}) {
        if (!this.available || !this.postProgram || !sourceCanvas) return false;
        const gl = this.gl;
        const u = this.postUniforms;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

        gl.useProgram(this.postProgram);
        gl.bindVertexArray(this.emptyVao);

        gl.uniform1i(u.u_sceneTex, 0);
        gl.uniform2f(u.u_resolution, this.canvas.width, this.canvas.height);
        gl.uniform1f(u.u_time, time);
        gl.uniform1f(u.u_bloom, config.bloom ?? 0.35);
        gl.uniform1f(u.u_vignette, config.vignette ?? 0.28);
        gl.uniform1f(u.u_grain, config.grain ?? 0.03);
        gl.uniform1f(u.u_saturation, config.saturation ?? 1.05);
        gl.uniform1f(u.u_contrast, config.contrast ?? 1.03);

        const grade = Array.isArray(config.grade) ? config.grade : [1, 1, 1];
        gl.uniform3f(u.u_grade, grade[0] ?? 1, grade[1] ?? 1, grade[2] ?? 1);
        gl.uniform1f(u.u_sunRays, config.sunRays ?? 0.0);

        const lp = Array.isArray(config.lightPos) ? config.lightPos : [0.5, 0.25];
        gl.uniform2f(u.u_lightPos, lp[0] ?? 0.5, lp[1] ?? 0.25);

        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
        return true;
    }
}

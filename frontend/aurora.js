// aurora.js — Fondo de aurora boreal para la pantalla de login.
// Módulo aislado: solo toca #login-screen y sus hijos #login-card, #login-pie y #aurora-flash.
// API: Aurora.start(), Aurora.stop(), Aurora.storm(), Aurora.flood() → Promise.
// Sin WebGL (o con WebGL por software) queda el degradado CSS de #login-screen.
(function () {
    'use strict';

    // Fracción de alto (desde abajo) donde cae el horizonte. Debe coincidir con
    // .aurora-paisaje en index.html: SVG de 36% de alto con el horizonte a la mitad.
    const HORIZONTE = 0.18;
    const DPR_MAX = 1.5;
    const PIXELES_MAX = 2.1e6;   // ~1080p: tope de píxeles para gráficos integrados
    const FLOOD_MS = 800;
    const STORM_MS = 600;
    const STORM_SUAVE = 0.6;   // la agitación acompaña a los puntos que caen, no los tapa

    const VERT = 'attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }';

    const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2  uRes;
uniform float uTime;
uniform vec2  uMouse;
uniform float uIntro;
uniform float uStorm;
uniform float uFlood;
uniform float uFade;
uniform float uHorizon;

const vec3 FONDO   = vec3(0.051, 0.059, 0.094);   // #0d0f18
const vec3 VERDE   = vec3(0.204, 0.898, 0.620);   // #34e59e
const vec3 VIOLETA = vec3(0.545, 0.486, 0.965);   // #8b7cf6

float azar(vec2 p) {
    p = fract(p * vec2(0.3183, 0.3679) + vec2(0.71, 0.113)) * 37.0;
    return fract(p.x * p.y * (p.x + p.y));
}

float ruido(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(azar(i), azar(i + vec2(1.0, 0.0)), f.x),
               mix(azar(i + vec2(0.0, 1.0)), azar(i + vec2(1.0, 1.0)), f.x), f.y);
}

float capas(vec2 p) {
    return 0.55 * ruido(p) + 0.30 * ruido(p * 2.1 + 3.7) + 0.15 * ruido(p * 4.3 + 9.1);
}

// Una cortina: filo inferior ondulante y brillante, rayos verticales que se apagan hacia arriba.
float cortina(vec2 p, float base, float semilla, float t) {
    float linea = base + 0.18 * (capas(vec2(p.x * 0.9 + semilla, t * 0.07)) - 0.5)
                       + 0.035 * sin(p.x * 2.3 + t * 0.21 + semilla);
    float d = p.y - linea;
    if (d < -0.04) return 0.0;
    float borde = smoothstep(-0.04, 0.0, d);
    float alto  = exp(-max(d, 0.0) * (3.2 - uFlood * 2.4));
    float rayos = ruido(vec2(p.x * 22.0 + 4.0 * ruido(vec2(p.x * 2.5, t * 0.12 + semilla)),
                             t * 0.35 + semilla));
    rayos = 0.35 + 0.65 * rayos * rayos;
    return borde * (alto + 0.5 * exp(-abs(d) * 70.0)) * rayos;
}

void main() {
    vec2 uv = gl_FragCoord.xy / uRes;
    vec2 q = uv;
    float lago = step(uv.y, uHorizon);
    float prof = clamp((uHorizon - uv.y) / uHorizon, 0.0, 1.0);
    if (lago > 0.5) {
        q.y = uHorizon + (uHorizon - uv.y) * 2.5;                     // espejo comprimido por la perspectiva
        q.x += 0.006 * prof * sin(uv.y * 260.0 + uTime * 1.3);        // ondas
    }

    float asp = uRes.x / uRes.y;
    vec2 base = vec2((q.x - 0.5) * asp, q.y);
    vec2 p = base + uMouse * vec2(0.06, 0.02);                        // parallax leve
    p.x += uStorm * 0.025 * sin(p.y * 40.0 + uTime * 30.0);           // agitación

    float sube = uFlood * 0.55;
    float g = cortina(p, 0.40 - sube, 0.0, uTime);
    float v = cortina(vec2(p.x * 0.8 + 1.3, p.y), 0.54 - sube * 0.8, 7.1, uTime * 0.85);

    vec3 tinte = mix(VERDE, VIOLETA, smoothstep(0.15, 0.55, p.y - (0.40 - sube)));
    vec3 luz = (tinte * g * 0.95 + VIOLETA * v * 0.55) * uIntro * (1.0 + uStorm * 0.6 + uFlood * 1.4)
             + mix(VERDE, VIOLETA, q.y) * uFlood * 0.35;

    // Estrellas: más lejanas que las cortinas, se mueven menos con el cursor.
    vec2 e = (base + uMouse * 0.01) * 90.0;
    vec2 c = floor(e);
    float h = azar(c);
    vec2 desv = vec2(azar(c + 17.0), azar(c + 41.0)) - 0.5;
    float est = step(0.965, h) * smoothstep(0.09, 0.0, length(fract(e) - 0.5 - desv * 0.7));
    est *= (0.55 + 0.45 * sin(uTime * (1.0 + h * 2.0) + h * 60.0)) * (1.0 - clamp((g + v) * 1.5, 0.0, 1.0));

    vec3 cielo = FONDO + vec3(0.012, 0.020, 0.035) * (1.0 - smoothstep(0.0, 0.7, q.y - uHorizon));
    vec3 col = cielo + vec3(0.8) * est + (1.0 - exp(-luz));

    if (lago > 0.5) col = mix(FONDO, col, 0.45 * (1.0 - prof * 0.5));
    gl_FragColor = vec4(mix(col, FONDO, uFade), 1.0);
}`;

    const $ = (id) => document.getElementById(id);
    const conGsap = () => typeof window.gsap !== 'undefined';
    const suave = (a, b, x) => { x = Math.min(Math.max((x - a) / (b - a), 0), 1); return x * x * (3 - 2 * x); };

    let s = null;   // estado mientras el login está visible

    function compilar(gl, tipo, fuente) {
        const sh = gl.createShader(tipo);
        gl.shaderSource(sh, fuente);
        gl.compileShader(sh);
        return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
    }

    function crearGL(pantalla) {
        const canvas = document.createElement('canvas');
        canvas.className = 'aurora-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        // failIfMajorPerformanceCaveat: con render por software mejor el degradado estático.
        const gl = canvas.getContext('webgl', {
            alpha: false, antialias: false, depth: false, stencil: false,
            powerPreference: 'low-power', failIfMajorPerformanceCaveat: true,
        });
        if (!gl) return null;
        const vs = compilar(gl, gl.VERTEX_SHADER, VERT);
        const fs = compilar(gl, gl.FRAGMENT_SHADER, FRAG);
        if (!vs || !fs) return null;
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
        gl.useProgram(prog);

        // Un triángulo que cubre toda la pantalla.
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const aPos = gl.getAttribLocation(prog, 'aPos');
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

        const u = {};
        ['uRes', 'uTime', 'uMouse', 'uIntro', 'uStorm', 'uFlood', 'uFade', 'uHorizon']
            .forEach((n) => { u[n] = gl.getUniformLocation(prog, n); });
        gl.uniform1f(u.uHorizon, HORIZONTE);

        const g = { canvas, gl, u };
        canvas.addEventListener('webglcontextlost', () => {
            // Reinicio de GPU: se suelta el canvas y queda el degradado CSS.
            if (!s || s.gl !== g) return;
            cancelAnimationFrame(s.raf);
            s.raf = 0;
            s.gl = null;
            canvas.remove();
        });
        pantalla.prepend(canvas);
        return g;
    }

    function dibujar(ahora) {
        const g = s.gl;
        if (!g) return;
        const { gl, u } = g;
        const ts = ahora - s.stormAt;
        const storm = ts >= 0 && ts < STORM_MS ? STORM_SUAVE * Math.sin(Math.PI * ts / STORM_MS) : 0;
        const fp = s.floodAt < 0 ? 0 : Math.min((ahora - s.floodAt) / FLOOD_MS, 1);
        gl.uniform1f(u.uTime, s.t);
        gl.uniform2f(u.uMouse, s.mouse[0], s.mouse[1]);
        gl.uniform1f(u.uIntro, s.reduce ? 1 : suave(0, 1.8, s.t));
        gl.uniform1f(u.uStorm, s.reduce ? 0 : storm);
        gl.uniform1f(u.uFlood, s.reduce ? 0 : suave(0, 0.6, fp));   // la aurora sube e inunda
        gl.uniform1f(u.uFade, s.reduce ? 0 : suave(0.6, 1, fp));    // y la luz se asienta en el fondo del panel
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return storm;
    }

    function cuadro(ahora) {
        s.raf = 0;
        const dt = s.last ? Math.min((ahora - s.last) / 1000, 0.1) : 0;
        s.last = ahora;
        const k = 1 - Math.exp(-dt / 0.35);   // seguimiento amortiguado del cursor, sin rebote
        s.mouse[0] += (s.target[0] - s.mouse[0]) * k;
        s.mouse[1] += (s.target[1] - s.mouse[1]) * k;
        const storm = dibujar(ahora) || 0;
        s.t += dt * (1 + storm * 4);          // la tormenta acelera el tiempo sin saltos
        if (s.gl && !document.hidden) s.raf = requestAnimationFrame(cuadro);
    }

    function redimensionar() {
        if (!s || !s.gl) return;
        const { canvas, gl, u } = s.gl;
        const w = canvas.clientWidth || window.innerWidth;
        const h = canvas.clientHeight || window.innerHeight;
        const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX, Math.sqrt(PIXELES_MAX / (w * h)));
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(u.uRes, canvas.width, canvas.height);
        if (s.reduce) dibujar(performance.now());   // sin bucle: un cuadro fijo
    }

    function alMover(e) {
        if (!s) return;
        s.target[0] = (e.clientX / window.innerWidth) * 2 - 1;
        s.target[1] = 1 - (e.clientY / window.innerHeight) * 2;
    }

    function alCambiarVisibilidad() {
        if (!s || !s.gl || s.reduce) return;
        if (document.hidden) {
            cancelAnimationFrame(s.raf);
            s.raf = 0;
        } else if (!s.raf) {
            s.last = 0;
            s.raf = requestAnimationFrame(cuadro);
        }
    }

    function entrada() {
        const card = $('login-card');
        const pie = $('login-pie');
        if (!conGsap() || !card) return;
        if (s.reduce) {
            gsap.fromTo([card, pie].filter(Boolean), { opacity: 0 }, { opacity: 1, duration: 0.4, ease: 'power1.out', clearProps: 'opacity' });
            return;
        }
        // Primero un resplandor; luego la tarjeta se forma desde esa luz y su contenido llega escalonado.
        const brillo = $('aurora-glow');
        const items = card.querySelectorAll('[data-fx="item"]');
        const tl = gsap.timeline();
        if (brillo) {
            tl.fromTo(brillo, { opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1, duration: 0.45, ease: 'power2.out' }, 0)
              .to(brillo, { opacity: 0, duration: 0.7, ease: 'power1.inOut', clearProps: 'opacity,transform' }, 0.95);
        }
        tl.fromTo(card, { opacity: 0, scale: 0.92, filter: 'blur(24px)' },
            { opacity: 1, scale: 1, filter: 'blur(0px)', duration: 1.1, ease: 'power3.out', clearProps: 'opacity,transform,filter' }, 0.2);
        if (items.length) {
            tl.fromTo(items, { opacity: 0, y: 8 },
                { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out', stagger: 0.06, clearProps: 'opacity,transform' }, 0.45);
        }
        if (pie) tl.fromTo(pie, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'power2.out', clearProps: 'opacity' }, 0.6);
        s.entradaTl = tl;
    }

    function start() {
        if (s && !s.flooding) return;   // ya en marcha (varios 401 seguidos llaman showLogin varias veces)
        stop();                         // tras un flood que no terminó en el panel (p. ej. /auth/me falló): rearmar

        const pantalla = $('login-screen');
        if (!pantalla) return;
        s = {
            reduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
            t: 0, last: 0, raf: 0, mouse: [0, 0], target: [0, 0],
            stormAt: -1e9, floodAt: -1, flooding: null, gl: null, entradaTl: null,
        };
        if (s.reduce) s.t = 30;   // aurora ya formada, quieta
        s.gl = crearGL(pantalla);
        window.addEventListener('resize', redimensionar);
        document.addEventListener('visibilitychange', alCambiarVisibilidad);
        if (!s.reduce) window.addEventListener('pointermove', alMover, { passive: true });
        redimensionar();
        if (s.gl && !s.reduce && !document.hidden) s.raf = requestAnimationFrame(cuadro);
        entrada();
    }

    function stop() {
        if (!s) return;
        cancelAnimationFrame(s.raf);
        window.removeEventListener('resize', redimensionar);
        document.removeEventListener('visibilitychange', alCambiarVisibilidad);
        window.removeEventListener('pointermove', alMover);
        if (s.entradaTl) s.entradaTl.kill();
        const el = [$('login-card'), $('login-pie'), $('aurora-flash'), $('aurora-glow'),
            ...document.querySelectorAll('#login-card [data-fx="item"]')].filter(Boolean);
        if ($('login-card')) $('login-card').inert = false;
        if (conGsap() && el.length) {
            gsap.killTweensOf(el);
            gsap.set(el, { clearProps: 'all' });
        }
        if (s.gl) {
            const g = s.gl;
            s.gl = null;
            const ext = g.gl.getExtension('WEBGL_lose_context');
            if (ext) ext.loseContext();   // libera la GPU para el panel
            g.canvas.remove();
        }
        s = null;
    }

    function storm() {
        if (!s) return;
        s.stormAt = performance.now();
        const flash = $('aurora-flash');
        if (conGsap() && flash) {
            gsap.fromTo(flash, { opacity: s.reduce ? 0.08 : 0.18 }, { opacity: 0, duration: 0.5, ease: 'power2.out' });
        }
    }

    function flood() {
        if (!s) return Promise.resolve();
        if (s.flooding) return s.flooding;
        const card = $('login-card');
        const pie = $('login-pie');
        if (card) card.inert = true;   // sin doble envío mientras se disuelve
        const ms = s.reduce ? 250 : (s.gl ? FLOOD_MS : 550);
        s.floodAt = performance.now();
        // Espera el temporizador de la aurora y la salida de la tarjeta; onInterrupt cubre un stop() a mitad.
        const espera = [new Promise((r) => setTimeout(r, ms))];
        if (conGsap() && card) {
            espera.push(new Promise((r) => gsap.fromTo(card, { filter: 'blur(0px) brightness(1)' }, s.reduce
                ? { opacity: 0, duration: 0.25, onComplete: r, onInterrupt: r }
                : { opacity: 0, y: -20, filter: 'blur(14px) brightness(1.5)', duration: 0.6, ease: 'power2.in', onComplete: r, onInterrupt: r })));
            if (pie) gsap.to(pie, { opacity: 0, duration: 0.3 });
        }
        s.flooding = Promise.all(espera).then(() => {});
        return s.flooding;
    }

    window.Aurora = { start, stop, storm, flood };
})();

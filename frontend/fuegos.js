// fuegos.js — Fuegos artificiales sobre el panel tras el primer acceso del día de cada usuario.
// Canvas 2D propio, sin librerías. No bloquea: el panel ya está visible y un clic o una tecla los cortan.
// Límites de destellos (WCAG 2.3.1): 3 salvas a ≥0,5 s, trazos finos, ~300 px de diámetro,
// sin fogonazo ni parpadeo. Con prefers-reduced-motion no se muestran.
// API: Fuegos.celebrar(usuario) → Promise, Fuegos.detener().
(function () {
    'use strict';

    const SALVAS = [
        { t: 0.0, color: '#34e59e' },
        { t: 0.5, color: '#8b7cf6' },
        { t: 1.0, color: '#34e59e' },
    ];
    const SUBIDA = 0.5;      // s que tarda el cohete en llegar
    const ESTRELLAS = 90;    // por estallido
    const ARRASTRE = 2.8;    // 1/s: v *= exp(-ARRASTRE·dt), igual a 60 y a 144 Hz
    const GRAVEDAD = 220;    // px/s²
    const VIDA = [1.0, 1.4]; // s de vida de cada estrella
    const TOPE_MS = 4000;    // seguro por si el rAF se detiene

    let activo = null;

    const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
    const azar = (a, b) => a + Math.random() * (b - a);

    function crearCanvas() {
        const c = document.createElement('canvas');
        c.id = 'fuegos';
        c.setAttribute('aria-hidden', 'true');
        // Resolución 1×: luces difusas, sin texto; ahorra píxeles a la GPU integrada.
        c.width = window.innerWidth;
        c.height = window.innerHeight;
        document.body.appendChild(c);
        return c;
    }

    function estallar(salva, x, y, v0) {
        const estrellas = [];
        for (let i = 0; i < ESTRELLAS; i++) {
            const ang = Math.random() * Math.PI * 2;
            const u = Math.random() * 2 - 1;
            const v = v0 * Math.sqrt(1 - u * u);   // esfera proyectada: más densidad en el borde
            estrellas.push({ x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, edad: 0, vida: azar(VIDA[0], VIDA[1]) });
        }
        salva.estrellas = estrellas;
    }

    function lanzar() {
        const canvas = crearCanvas();
        const ctx = canvas.getContext('2d');
        const w = canvas.width;
        const h = canvas.height;
        const v0 = Math.min(Math.max(Math.min(w, h) * 0.45, 220), 420);   // radio final ≈ v0/ARRASTRE ≤ 150 px
        const salvas = SALVAS.map((s) => ({
            ...s,
            x0: azar(0.25, 0.75) * w,
            x1: 0, y1: azar(0.2, 0.4) * h,
            estrellas: null,
        }));
        salvas.forEach((s) => { s.x1 = s.x0 + azar(-0.05, 0.05) * w; });

        return new Promise((resolve) => {
            let raf = 0;
            let t = 0;
            let last = 0;
            const fin = () => {
                if (activo !== yo) return;
                activo = null;
                cancelAnimationFrame(raf);
                clearTimeout(seguro);
                window.removeEventListener('pointerdown', fin, true);
                window.removeEventListener('keydown', fin, true);
                document.removeEventListener('visibilitychange', alOcultar);
                canvas.remove();
                resolve();
            };
            const alOcultar = () => { if (document.hidden) fin(); };
            const yo = { fin };
            activo = yo;
            const seguro = setTimeout(fin, TOPE_MS);
            window.addEventListener('pointerdown', fin, true);
            window.addEventListener('keydown', fin, true);
            document.addEventListener('visibilitychange', alOcultar);

            function cuadro(ahora) {
                const dt = last ? Math.min((ahora - last) / 1000, 0.05) : 0;
                last = ahora;
                t += dt;
                const frena = Math.exp(-ARRASTRE * dt);
                ctx.clearRect(0, 0, w, h);
                ctx.globalCompositeOperation = 'lighter';
                ctx.lineWidth = 2;
                ctx.lineCap = 'round';
                let vivas = false;

                for (const s of salvas) {
                    const edad = t - s.t;
                    if (edad < 0) { vivas = true; continue; }
                    ctx.strokeStyle = s.color;
                    if (!s.estrellas) {
                        // Cohete: duración fija con ease-out; deja una estela corta.
                        const p = Math.min(edad / SUBIDA, 1);
                        const k = 1 - Math.pow(1 - p, 3);
                        const kPrev = 1 - Math.pow(1 - Math.max(p - 0.08, 0), 3);
                        const y = h + (s.y1 - h) * k;
                        const x = s.x0 + (s.x1 - s.x0) * k;
                        ctx.globalAlpha = 0.85;
                        ctx.beginPath();
                        ctx.moveTo(s.x0 + (s.x1 - s.x0) * kPrev, h + (s.y1 - h) * kPrev);
                        ctx.lineTo(x, y);
                        ctx.stroke();
                        if (p >= 1) estallar(s, s.x1, s.y1, v0);
                        vivas = true;
                        continue;
                    }
                    for (const e of s.estrellas) {
                        e.edad += dt;
                        if (e.edad >= e.vida) continue;
                        vivas = true;
                        e.vx *= frena;
                        e.vy = e.vy * frena + GRAVEDAD * dt;
                        e.x += e.vx * dt;
                        e.y += e.vy * dt;
                        const r = e.edad / e.vida;
                        ctx.globalAlpha = 1 - r * r;   // brillo sostenido y apagado gradual, sin parpadeo
                        ctx.beginPath();
                        ctx.moveTo(e.x - e.vx * 0.04, e.y - e.vy * 0.04);
                        ctx.lineTo(e.x, e.y);
                        ctx.stroke();
                    }
                }
                if (vivas) raf = requestAnimationFrame(cuadro);
                else fin();
            }
            raf = requestAnimationFrame(cuadro);
        });
    }

    function celebrar(usuario) {
        if (activo || !usuario || document.hidden) return Promise.resolve();
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
        const clave = `celebracion:${usuario}`;
        try {
            if (localStorage.getItem(clave) === hoy()) return Promise.resolve();
            localStorage.setItem(clave, hoy());
        } catch (e) {
            return Promise.resolve();   // almacenamiento bloqueado: sin control diario, mejor no repetir
        }
        return lanzar();
    }

    function detener() {
        if (activo) activo.fin();
    }

    window.Fuegos = { celebrar, detener };
})();

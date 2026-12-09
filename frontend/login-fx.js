// login-fx.js — Efectos del formulario de login: los puntos de la contraseña caen al fallar
// y forman un check al acertar. Solo lee la longitud de la contraseña; su valor nunca va al DOM.
// API: LoginFX.fail() → Promise, LoginFX.success() → Promise, LoginFX.reset(), LoginFX.busy().
(function () {
    'use strict';

    const GRAVEDAD = 1800;   // px/s²
    const REBOTE = 0.45;     // restitución contra el borde inferior de la tarjeta
    const FRICCION = 0.85;   // pérdida de velocidad horizontal en cada rebote
    const VIDA = 1.2;        // s antes de empezar a desvanecerse
    const FUNDIDO = 0.3;     // s de desvanecimiento

    const $ = (id) => document.getElementById(id);
    const conGsap = () => typeof window.gsap !== 'undefined';
    const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

    let ocupado = false;
    let raf = 0;
    let tl = null;
    let pendiente = null;   // animación en curso; reset() la resuelve sin efectos finales

    function crearCapa(card) {
        quitarCapa();
        const capa = document.createElement('div');
        capa.id = 'login-fx';
        capa.setAttribute('aria-hidden', 'true');
        card.appendChild(capa);
        return capa;
    }

    function quitarCapa() {
        const capa = $('login-fx');
        if (capa) capa.remove();
    }

    // Centro de cada viñeta visible del input, en coordenadas de la tarjeta.
    // shortcut: mide la máscara «•» de Chrome/Edge; Firefox usa «●» y los puntos quedarían algo desplazados.
    function medirPuntos(input, card) {
        const n = [...input.value].length;
        if (!n) return [];
        const cs = getComputedStyle(input);
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const ancho = ctx.measureText('•').width;
        const ri = input.getBoundingClientRect();
        const rc = card.getBoundingClientRect();
        const izq = ri.left - rc.left;
        const x0 = izq + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) - input.scrollLeft;
        const y = ri.top - rc.top + ri.height / 2;
        const puntos = [];
        for (let i = 0; i < n; i++) {
            const x = x0 + ancho * (i + 0.5);
            if (x >= izq && x <= izq + ri.width) puntos.push({ x, y });
        }
        return puntos;
    }

    function sembrar(capa, pos, color) {
        return pos.map((p) => {
            const el = document.createElement('span');
            el.className = 'fx-punto';
            el.style.background = color;
            el.style.transform = `translate(${p.x}px, ${p.y}px)`;
            capa.appendChild(el);
            return { el, x: p.x, y: p.y };
        });
    }

    function crearCheck(capa, cx, cy) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('class', 'fx-check');
        svg.style.left = `${cx - 12}px`;
        svg.style.top = `${cy - 12}px`;
        const trazo = document.createElementNS(ns, 'path');
        trazo.setAttribute('d', 'M5 12.5l4.5 4.5L19 7.5');
        svg.appendChild(trazo);
        capa.appendChild(svg);
        const largo = trazo.getTotalLength();
        trazo.style.strokeDasharray = largo;
        trazo.style.strokeDashoffset = largo;
        return { trazo, largo };
    }

    // Caída con gravedad y rebotes; cada punto sale 15–25 ms después del anterior, de izquierda a derecha.
    function caer(puntos, suelo) {
        if (!puntos.length) return Promise.resolve();
        let desfase = 0;
        puntos.forEach((p) => {
            p.vx = (Math.random() * 2 - 1) * 60;
            p.vy = -(80 + Math.random() * 80);
            p.inicio = desfase / 1000;
            desfase += 15 + Math.random() * 10;
        });
        const fin = puntos[puntos.length - 1].inicio + VIDA + FUNDIDO;
        let t0 = 0;
        let last = 0;
        return new Promise((resolve) => {
            raf = requestAnimationFrame(function paso(ahora) {
                if (!t0) t0 = last = ahora;
                const dt = Math.min((ahora - last) / 1000, 1 / 30);
                last = ahora;
                const t = (ahora - t0) / 1000;
                for (const p of puntos) {
                    const edad = t - p.inicio;
                    if (edad < 0) continue;
                    p.vy += GRAVEDAD * dt;
                    p.x += p.vx * dt;
                    p.y += p.vy * dt;
                    if (p.y > suelo) {
                        p.y = suelo;
                        p.vy *= -REBOTE;
                        p.vx *= FRICCION;
                    }
                    p.el.style.transform = `translate(${p.x}px, ${p.y}px)`;
                    p.el.style.opacity = edad < VIDA ? 1 : Math.max(0, 1 - (edad - VIDA) / FUNDIDO);
                }
                if (t < fin) {
                    raf = requestAnimationFrame(paso);
                } else {
                    raf = 0;
                    resolve();
                }
            });
        });
    }

    function terminar(promesa, alFinal) {
        return new Promise((resolve) => {
            const yo = { resolve };
            pendiente = yo;
            promesa.then(() => {
                if (pendiente !== yo) return;   // reset() ya la cerró
                pendiente = null;
                ocupado = false;
                quitarCapa();
                if (alFinal) alFinal();
                resolve();
            });
        });
    }

    function fail() {
        const card = $('login-card');
        const user = $('login-username');
        const input = $('login-password');
        if (ocupado || !card || !input) return Promise.resolve();
        ocupado = true;
        const quieto = reduce();

        // Si falta un campo se señala ese y la contraseña escrita se conserva.
        const vacio = user && !user.value.trim() ? user : (!input.value ? input : null);
        const campo = vacio || input;
        campo.classList.add('fx-error');
        campo.addEventListener('input', () => campo.classList.remove('fx-error'), { once: true });

        const err = $('login-error');
        if (conGsap() && err) {
            gsap.fromTo(err, quieto ? { opacity: 0 } : { opacity: 0, y: -6 },
                { opacity: 1, y: 0, duration: quieto ? 0.2 : 0.3, ease: 'power2.out', clearProps: 'opacity,transform' });
        }
        if (window.Aurora) window.Aurora.storm();

        let hecho;
        if (vacio) {
            if (conGsap() && !quieto) {
                gsap.fromTo(vacio, { x: 0 }, { keyframes: { x: [0, -6, 5, -3, 0] }, duration: 0.3, ease: 'none', clearProps: 'transform' });
            }
            hecho = esperar(quieto ? 0 : 300);
        } else if (quieto) {
            input.value = '';
            hecho = Promise.resolve();
        } else {
            const capa = crearCapa(card);
            const puntos = sembrar(capa, medirPuntos(input, card), getComputedStyle(input).color);
            // Las viñetas desaparecen en el mismo cuadro en que aparecen los puntos; el color
            // vuelve al cuadro siguiente para que se pueda reescribir sin esperar a la caída.
            input.style.color = 'transparent';
            input.value = '';
            requestAnimationFrame(() => { input.style.color = ''; });
            hecho = caer(puntos, capa.clientHeight - 4);
        }

        const focoInicial = document.activeElement;
        return terminar(hecho, () => {
            input.style.color = '';
            // No se roba el foco si el usuario lo movió a otro campo mientras corría la animación.
            const activo = document.activeElement;
            if (activo === focoInicial || !(activo instanceof HTMLInputElement)) campo.focus({ preventScroll: true });
        });
    }

    function success() {
        const card = $('login-card');
        const input = $('login-password');
        const inundar = () => (window.Aurora ? window.Aurora.flood() : Promise.resolve());
        if (ocupado || !card || !input) return inundar();
        ocupado = true;
        card.inert = true;   // sin doble envío ni edición mientras se disuelve
        input.classList.remove('fx-error');
        input.classList.add('fx-ok');
        const btn = $('login-btn');
        if (btn) btn.textContent = 'Bienvenido';

        const capa = crearCapa(card);
        const ri = input.getBoundingClientRect();
        const rc = card.getBoundingClientRect();
        const cx = ri.left - rc.left + ri.width / 2;
        const cy = ri.top - rc.top + ri.height / 2;
        const pos = medirPuntos(input, card);
        const { trazo, largo } = crearCheck(capa, cx, cy);

        let flujo;
        if (reduce() || !conGsap()) {
            input.style.color = 'transparent';
            trazo.style.strokeDashoffset = '0';   // check estático
            flujo = esperar(200).then(inundar);
        } else {
            const puntos = sembrar(capa, pos, getComputedStyle(input).color).map((p) => p.el);
            input.style.color = 'transparent';
            flujo = new Promise((res) => {
                // 0–0.3 s convergen · 0.3–0.6 s se dibuja el ✓ · 0.6 s aurora y salida (~0.8 s): total ~1.4 s
                tl = gsap.timeline();
                if (puntos.length) {
                    tl.to(puntos, { x: cx, y: cy, duration: 0.3, ease: 'power2.in', stagger: { amount: 0.05 } }, 0)
                      .to(puntos, { opacity: 0, scale: 0.3, duration: 0.12 }, 0.3);
                }
                tl.fromTo(trazo, { strokeDashoffset: largo }, { strokeDashoffset: 0, duration: 0.3, ease: 'power2.out' }, 0.3)
                  .call(() => res(inundar()), null, 0.6);
            });
        }
        // La contraseña no se queda en el campo para el próximo login (cierre de sesión o inactividad).
        return terminar(flujo, () => { input.value = ''; });
    }

    function reset() {
        cancelAnimationFrame(raf);
        raf = 0;
        if (tl) {
            tl.kill();
            tl = null;
        }
        const user = $('login-username');
        const input = $('login-password');
        const campos = [user, input].filter(Boolean);
        const err = $('login-error');
        if (conGsap()) {
            const el = err ? [...campos, err] : campos;
            gsap.killTweensOf(el);
            gsap.set(el, { clearProps: 'transform,opacity' });
        }
        quitarCapa();
        campos.forEach((c) => c.classList.remove('fx-error', 'fx-ok'));
        if (input) input.style.color = '';
        const btn = $('login-btn');
        if (btn) btn.textContent = 'Ingresar';
        ocupado = false;
        if (pendiente) {
            const p = pendiente;
            pendiente = null;
            p.resolve();
        }
    }

    window.LoginFX = { fail, success, reset, busy: () => ocupado };
})();

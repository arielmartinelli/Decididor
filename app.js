/* ==========================================================================
   DECIDIDOR - CORE APPLICATION LOGIC (VINTAGE STAMP EDITION)
   ========================================================================== */
'use strict';

// --- CONSTANTS ---------------------------------------------------------------
const KEYS = {
    muted: 'decididor_muted',
    motion: 'decididor_motion',
    ruleta: 'decididor_ruleta_options',
    dice: 'decididor_dice_options',
    removeWinner: 'decididor_remove_winner',
    history: 'decididor_history',
    tab: 'decididor_last_tab',
    pairs: 'decididor_pairs'
};

const MAX_OPTIONS = 24;
const MAX_HISTORY = 40;
const MAX_WEIGHT = 20;

const TAB_SLUGS = {
    'si-no': 'tab-si-no',
    'vos-yo': 'tab-vos-yo',
    'ruleta': 'tab-ruleta',
    'dado': 'tab-dado'
};
const SLUG_BY_TAB = Object.fromEntries(
    Object.entries(TAB_SLUGS).map(([slug, id]) => [id, slug])
);

// --- TINY HELPERS ------------------------------------------------------------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/** Safe localStorage wrapper: never lets corrupt data break boot. */
const Store = {
    get(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (raw === null) return fallback;
            return JSON.parse(raw);
        } catch (err) {
            console.warn(`[Decididor] Dato corrupto en "${key}", se descarta.`, err);
            try { localStorage.removeItem(key); } catch (_) { /* modo privado */ }
            return fallback;
        }
    },
    set(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (err) {
            console.warn(`[Decididor] No se pudo guardar "${key}".`, err);
        }
    },
    remove(key) {
        try { localStorage.removeItem(key); } catch (_) { /* noop */ }
    }
};

/** Crypto-backed randomness with a Math.random fallback. */
const Rand = {
    float() {
        const c = window.crypto || window.msCrypto;
        if (c && typeof c.getRandomValues === 'function') {
            const buf = new Uint32Array(1);
            c.getRandomValues(buf);
            return buf[0] / 4294967296;
        }
        return Math.random();
    },
    int(n) { return Math.floor(this.float() * n); },
    range(min, max) { return min + this.float() * (max - min); },
    pick(arr) { return arr[this.int(arr.length)]; }
};

/** Reduced-motion state: OS preference plus an explicit user override. */
const Motion = {
    mq: window.matchMedia('(prefers-reduced-motion: reduce)'),
    override: null, // null = seguir al sistema, true = animar, false = no animar

    init() {
        const saved = Store.get(KEYS.motion, null);
        this.override = (saved === true || saved === false) ? saved : null;
        this.mq.addEventListener('change', () => this.apply());
        this.apply();
    },

    get reduced() {
        if (this.override === null) return this.mq.matches;
        return this.override === false;
    },

    toggle() {
        this.override = this.reduced ? true : false;
        Store.set(KEYS.motion, this.override);
        this.apply();
    },

    apply() {
        document.documentElement.classList.toggle('reduced-motion', this.reduced);
        const btn = $('#motion-toggle');
        const label = $('#motion-label');
        if (btn) btn.setAttribute('aria-pressed', String(!this.reduced));
        if (label) label.textContent = this.reduced ? 'Sin animar' : 'Animaciones';
    }
};

/** Optional haptic feedback on supported devices. */
const Haptics = {
    can() {
        return typeof navigator !== 'undefined' &&
            typeof navigator.vibrate === 'function' &&
            !SoundEngine.muted &&
            !Motion.reduced;
    },
    tap(pattern) {
        if (!this.can()) return;
        try { navigator.vibrate(pattern); } catch (_) { /* noop */ }
    }
};

/** Screen-reader announcements. */
function announce(message) {
    const el = $('#sr-announcer');
    if (!el) return;
    el.textContent = '';
    // Forzar que el lector vuelva a leer aunque el texto se repita.
    window.setTimeout(() => { el.textContent = message; }, 40);
}

let toastTimer = null;
function toast(message) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    // Reiniciar la animación de entrada.
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
        el.classList.remove('show');
        window.setTimeout(() => { el.hidden = true; }, 260);
    }, 2200);
}

async function copyText(text) {
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (_) { /* cae al fallback */ }

    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
    } catch (_) {
        return false;
    }
}


// ==========================================================================
// SOUND ENGINE (Web Audio API)
// ==========================================================================
const SoundEngine = {
    audioCtx: null,
    muted: false,
    master: null,

    init() {
        const saved = Store.get(KEYS.muted, false);
        this.muted = saved === true;
        this.updateToggleButton();
    },

    getAudioContext() {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        if (!this.audioCtx) {
            try {
                this.audioCtx = new Ctx();
                this.master = this.audioCtx.createGain();
                this.master.gain.value = 0.9;
                this.master.connect(this.audioCtx.destination);
            } catch (err) {
                console.warn('[Decididor] Web Audio no disponible.', err);
                return null;
            }
        }
        if (this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => { /* requiere gesto del usuario */ });
        }
        return this.audioCtx;
    },

    toggleMute() {
        this.muted = !this.muted;
        Store.set(KEYS.muted, this.muted);
        this.updateToggleButton();
    },

    updateToggleButton() {
        const btn = $('#sound-toggle');
        if (!btn) return;
        const iconOn = $('.icon-speaker-on', btn);
        const iconOff = $('.icon-speaker-off', btn);
        const label = $('#sound-label');

        // El estado se expresa con aria-pressed y el CSS lo usa como hook.
        btn.setAttribute('aria-pressed', String(!this.muted));
        if (iconOn) iconOn.classList.toggle('hidden', this.muted);
        if (iconOff) iconOff.classList.toggle('hidden', !this.muted);
        if (label) label.textContent = this.muted ? 'Silencio' : 'Sonido';
    },

    /** Ruido de fricción para el raspado. */
    playScratch() {
        if (this.muted) return;
        const ctx = this.getAudioContext();
        if (!ctx) return;

        const duration = 0.15;
        const bufferSize = Math.floor(ctx.sampleRate * duration);
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

        const noise = ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        const baseFreq = 950 + Math.random() * 400;
        filter.frequency.setValueAtTime(baseFreq, ctx.currentTime);
        filter.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, ctx.currentTime + duration);
        filter.Q.setValueAtTime(1.1, ctx.currentTime);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.master);
        noise.start();
        noise.stop(ctx.currentTime + duration);
    },

    /** Tic corto para la ruleta y la interfaz. */
    playClick(frequency = 1100, volume = 0.12) {
        if (this.muted) return;
        const ctx = this.getAudioContext();
        if (!ctx) return;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(frequency, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(frequency * 0.45, ctx.currentTime + 0.03);

        gain.gain.setValueAtTime(volume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.03);

        osc.connect(gain);
        gain.connect(this.master);
        osc.start();
        osc.stop(ctx.currentTime + 0.04);
    },

    /** Golpe grave del dado. */
    playDice(pitch = 130, volume = 0.25) {
        if (this.muted) return;
        const ctx = this.getAudioContext();
        if (!ctx) return;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(pitch, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(35, ctx.currentTime + 0.08);

        gain.gain.setValueAtTime(volume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);

        osc.connect(gain);
        gain.connect(this.master);
        osc.start();
        osc.stop(ctx.currentTime + 0.09);
    },

    /** Arpegio de victoria. */
    playWin() {
        if (this.muted) return;
        const ctx = this.getAudioContext();
        if (!ctx) return;

        const now = ctx.currentTime;
        const notes = [440.00, 554.37, 659.25, 880.00];

        notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const at = now + idx * 0.08;

            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, at);

            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.linearRampToValueAtTime(0.08, at + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, at + 0.22);

            osc.connect(gain);
            gain.connect(this.master);
            osc.start(at);
            osc.stop(at + 0.25);
        });
    },

    /** Golpe seco del sello sobre el resultado. */
    playStamp() {
        if (this.muted) return;
        const ctx = this.getAudioContext();
        if (!ctx) return;

        const now = ctx.currentTime;
        const bufferSize = Math.floor(ctx.sampleRate * 0.09);
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1400, now);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.master);
        noise.start(now);
        noise.stop(now + 0.11);
    }
};


// ==========================================================================
// PARTICLE ENGINE (confetti + polvo de raspado)
// ==========================================================================
class ParticleEngine {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
        this.particles = [];
        this.active = false;
        this.dpr = 1;
        this.maxParticles = 420;

        if (!this.canvas) return;

        this.resizeCanvas();
        let resizeTimer = null;
        window.addEventListener('resize', () => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(() => this.resizeCanvas(), 120);
        });

        // Pausar cuando la pestaña no está visible: no gastar batería de fondo.
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.particles.length = 0;
                this.active = false;
                this.clear();
            }
        });
    }

    resizeCanvas() {
        if (!this.canvas) return;
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = Math.round(window.innerWidth * this.dpr);
        this.canvas.height = Math.round(window.innerHeight * this.dpr);
        this.canvas.style.width = window.innerWidth + 'px';
        this.canvas.style.height = window.innerHeight + 'px';
    }

    clear() {
        if (!this.ctx) return;
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    spawn(x, y, count = 75) {
        if (!this.ctx) return;
        if (Motion.reduced) return; // sin lluvia de partículas si el usuario la evita

        const colors = ['#d95d39', '#4f7c7a', '#e5b25d', '#d18a99', '#86a397', '#8a4f7d'];
        const shapes = ['rect', 'circle', 'triangle'];
        const spawnX = Number.isFinite(x) ? x : window.innerWidth / 2;
        const spawnY = Number.isFinite(y) ? y : window.innerHeight / 3;

        for (let i = 0; i < count; i++) {
            if (this.particles.length >= this.maxParticles) break;
            this.particles.push({
                x: spawnX,
                y: spawnY,
                radius: Rand.range(4, 9),
                color: Rand.pick(colors),
                // La forma se fija al nacer: si dependiera del índice del array
                // cambiaría en cada frame al eliminar partículas.
                shape: Rand.pick(shapes),
                vx: (Rand.float() - 0.5) * 14,
                vy: (Rand.float() - 0.75) * 14 - 3,
                gravity: 0.25,
                drag: 0.98,
                rotation: Rand.float() * 360,
                rotationSpeed: (Rand.float() - 0.5) * 6,
                opacity: 1,
                decay: Rand.range(0.008, 0.02)
            });
        }
        this.start();
    }

    /** Polvillo de papel que salta al raspar. */
    spawnDust(x, y, count = 5) {
        if (!this.ctx || Motion.reduced) return;
        const colors = ['#c5af95', '#b79f82', '#d2c0aa', '#9c876c'];

        for (let i = 0; i < count; i++) {
            if (this.particles.length >= this.maxParticles) break;
            this.particles.push({
                x: x + (Rand.float() - 0.5) * 14,
                y: y + (Rand.float() - 0.5) * 14,
                radius: Rand.range(1, 3),
                color: Rand.pick(colors),
                shape: 'circle',
                vx: (Rand.float() - 0.5) * 3.5,
                vy: -Rand.float() * 2.4 - 0.4,
                gravity: 0.16,
                drag: 0.96,
                rotation: 0,
                rotationSpeed: 0,
                opacity: 0.85,
                decay: Rand.range(0.022, 0.05)
            });
        }
        this.start();
    }

    start() {
        if (this.active || document.hidden) return;
        this.active = true;
        requestAnimationFrame(() => this.loop());
    }

    loop() {
        if (!this.active || !this.ctx) return;

        const ctx = this.ctx;
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

        const h = window.innerHeight;

        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vy += p.gravity;
            p.vx *= p.drag;
            p.rotation += p.rotationSpeed;
            p.opacity -= p.decay;

            if (p.opacity <= 0 || p.y > h + 40) {
                this.particles.splice(i, 1);
                continue;
            }

            ctx.save();
            ctx.translate(p.x, p.y);
            if (p.rotation) ctx.rotate((p.rotation * Math.PI) / 180);
            ctx.fillStyle = p.color;
            ctx.globalAlpha = clamp(p.opacity, 0, 1);

            if (p.shape === 'rect') {
                ctx.fillRect(-p.radius, -p.radius / 2, p.radius * 2, p.radius);
            } else if (p.shape === 'circle') {
                ctx.beginPath();
                ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.beginPath();
                ctx.moveTo(0, -p.radius);
                ctx.lineTo(p.radius, p.radius);
                ctx.lineTo(-p.radius, p.radius);
                ctx.closePath();
                ctx.fill();
            }
            ctx.restore();
        }

        if (this.particles.length === 0) {
            this.active = false;
            this.clear();
        } else {
            requestAnimationFrame(() => this.loop());
        }
    }
}

let particles;


// ==========================================================================
// HISTORIAL DE DECISIONES
// ==========================================================================
const HistoryLog = {
    items: [],
    lastFocused: null,

    labels: {
        'si-no': '¿Sí o No?',
        'vos-yo': '¿Vos o Yo?',
        'ruleta': 'Ruleta',
        'dado': 'Dado'
    },
    icons: {
        'si-no': '❓',
        'vos-yo': '👥',
        'ruleta': '🎡',
        'dado': '🎲'
    },

    init() {
        const raw = Store.get(KEYS.history, []);
        this.items = Array.isArray(raw)
            ? raw.filter(it => it && typeof it.result === 'string' && typeof it.tool === 'string').slice(0, MAX_HISTORY)
            : [];

        $('#history-toggle').addEventListener('click', () => this.toggle());
        $('#history-close').addEventListener('click', () => this.close());
        $('#drawer-backdrop').addEventListener('click', () => this.close());

        $('#history-clear').addEventListener('click', () => {
            this.items = [];
            Store.remove(KEYS.history);
            this.render();
            SoundEngine.playClick(700);
            announce('Historial borrado');
        });

        $('#history-copy').addEventListener('click', async () => {
            if (this.items.length === 0) { toast('No hay nada para copiar'); return; }
            const text = this.items
                .map(it => `${this.formatDate(it.at)} · ${this.labels[it.tool] || it.tool}: ${it.result}`)
                .join('\n');
            toast(await copyText(text) ? 'Historial copiado' : 'No se pudo copiar');
        });

        this.render();
    },

    add(tool, result) {
        this.items.unshift({ tool, result, at: Date.now() });
        if (this.items.length > MAX_HISTORY) this.items.length = MAX_HISTORY;
        Store.set(KEYS.history, this.items);
        this.render();
    },

    formatDate(ts) {
        try {
            return new Intl.DateTimeFormat('es-AR', {
                day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
            }).format(new Date(ts));
        } catch (_) {
            return new Date(ts).toLocaleString();
        }
    },

    render() {
        const list = $('#history-list');
        const empty = $('#history-empty');
        const count = $('#history-count');
        list.textContent = '';

        empty.classList.toggle('hidden', this.items.length > 0);
        count.hidden = this.items.length === 0;
        count.textContent = String(this.items.length);

        this.items.forEach(item => {
            const li = document.createElement('li');

            const icon = document.createElement('span');
            icon.className = 'history-icon';
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = this.icons[item.tool] || '•';

            const body = document.createElement('div');
            body.className = 'history-body';

            const result = document.createElement('strong');
            result.textContent = item.result;

            const meta = document.createElement('span');
            meta.className = 'history-meta';
            meta.textContent = `${this.labels[item.tool] || item.tool} · ${this.formatDate(item.at)}`;

            body.append(result, meta);
            li.append(icon, body);
            list.appendChild(li);
        });
    },

    get isOpen() {
        return !$('#history-drawer').hidden;
    },

    toggle() { this.isOpen ? this.close() : this.open(); },

    open() {
        this.lastFocused = document.activeElement;
        const drawer = $('#history-drawer');
        drawer.hidden = false;
        $('#drawer-backdrop').hidden = false;
        // Forzar reflow para que la transición de entrada corra.
        void drawer.offsetWidth;
        drawer.classList.add('open');
        $('#drawer-backdrop').classList.add('open');
        $('#history-toggle').setAttribute('aria-expanded', 'true');
        $('#history-close').focus();
        SoundEngine.playClick(1250);
    },

    close() {
        const drawer = $('#history-drawer');
        const backdrop = $('#drawer-backdrop');
        if (drawer.hidden) return;

        drawer.classList.remove('open');
        backdrop.classList.remove('open');
        $('#history-toggle').setAttribute('aria-expanded', 'false');

        window.setTimeout(() => {
            drawer.hidden = true;
            backdrop.hidden = true;
        }, Motion.reduced ? 0 : 260);

        if (this.lastFocused && document.contains(this.lastFocused)) {
            this.lastFocused.focus();
        } else {
            $('#history-toggle').focus();
        }
    },

    /** Ciclo de foco simple dentro del panel. */
    trapFocus(e) {
        if (!this.isOpen || e.key !== 'Tab') return;
        const focusables = $$('button, [href], input, textarea, [tabindex]:not([tabindex="-1"])', $('#history-drawer'))
            .filter(el => !el.disabled && el.offsetParent !== null);
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    }
};


// ==========================================================================
// RESULTADO: SELLO ESTAMPADO + COPIAR
// ==========================================================================
function showWinner(cardId, textId, value) {
    const card = document.getElementById(cardId);
    const text = document.getElementById(textId);
    text.textContent = value;
    card.classList.remove('hidden');

    // Reiniciar la animación de estampado.
    card.classList.remove('slam');
    void card.offsetWidth;
    card.classList.add('slam');

    SoundEngine.playStamp();
    window.setTimeout(() => SoundEngine.playWin(), Motion.reduced ? 0 : 160);
    Haptics.tap([12, 40, 22]);
    announce(`Resultado: ${value}`);
}


// ==========================================================================
// COMPONENTE: RASPADITA (DISEÑO DE ESTAMPILLA)
// ==========================================================================
class ScratchCard {
    constructor(container, textOption, index, total, onReveal) {
        this.container = container;
        this.textOption = textOption;
        this.index = index;
        this.total = total;
        this.onReveal = onReveal;

        this.revealed = false;
        this.isDrawing = false;
        this.lastX = null;
        this.lastY = null;
        this.lastScratchSound = 0;
        this.lastDust = 0;
        this.checkTimeout = null;
        this.destroyed = false;

        this.initDOM();
        this.initCanvas();
        this.bindEvents();
        this.observeResize();
    }

    initDOM() {
        this.container.textContent = '';
        this.container.className = 'scratch-card';
        // Alternativa accesible: la tarjeta es operable con teclado.
        this.container.setAttribute('role', 'button');
        this.container.setAttribute('tabindex', '0');
        this.updateAriaLabel();

        const underlay = document.createElement('div');
        underlay.className = 'scratch-card-underlay';

        const resultText = document.createElement('div');
        resultText.className = 'scratch-result';
        resultText.dataset.variant = this.index % 2 === 0 ? 'a' : 'b';
        resultText.textContent = this.textOption;
        underlay.appendChild(resultText);

        const canvas = document.createElement('canvas');
        canvas.className = 'scratch-card-canvas';
        canvas.setAttribute('aria-hidden', 'true');

        this.container.append(underlay, canvas);
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    }

    updateAriaLabel() {
        this.container.setAttribute(
            'aria-label',
            this.revealed
                ? `Tarjeta ${this.index + 1} de ${this.total}: ${this.textOption}`
                : `Tarjeta ${this.index + 1} de ${this.total}, sin revelar. Presioná Enter para revelar.`
        );
    }

    initCanvas() {
        const rect = this.container.getBoundingClientRect();
        // Si la pestaña está oculta el rect es 0: usamos una medida por defecto
        // y el ResizeObserver corrige cuando se hace visible.
        const w = Math.round(rect.width) || 250;
        const h = Math.round(rect.height) || 172;

        this.canvas.width = w;
        this.canvas.height = h;
        this.drawOverlay();
    }

    drawOverlay() {
        const w = this.canvas.width;
        const h = this.canvas.height;
        const ctx = this.ctx;

        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, w, h);

        // Papel madera
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#d2c0aa');
        grad.addColorStop(0.5, '#c5af95');
        grad.addColorStop(1, '#b79f82');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Fibra del papel
        ctx.fillStyle = 'rgba(60, 53, 48, 0.08)';
        for (let i = 0; i < 45; i++) {
            ctx.beginPath();
            ctx.arc(Math.random() * w, Math.random() * h, Math.random() * 1.5 + 0.4, 0, Math.PI * 2);
            ctx.fill();
        }

        // Matasellos
        ctx.strokeStyle = 'rgba(60, 53, 48, 0.45)';
        ctx.lineWidth = 1.8;
        ctx.save();
        ctx.translate(w / 2, h / 2);

        const stampScale = Math.min(w / 250, h / 170, 1);
        ctx.scale(stampScale, stampScale);

        const waveWidth = w / stampScale;
        ctx.beginPath();
        for (let lineY = -35; lineY <= 35; lineY += 16) {
            ctx.moveTo(-waveWidth / 2 + 15, lineY);
            ctx.bezierCurveTo(-waveWidth / 4, lineY - 8, -waveWidth / 4, lineY + 8, -52, lineY);
            ctx.moveTo(52, lineY);
            ctx.bezierCurveTo(waveWidth / 4, lineY - 8, waveWidth / 4, lineY + 8, waveWidth / 2 - 15, lineY);
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 47, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(60, 53, 48, 0.55)';
        ctx.font = '800 9px Outfit, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('POSTAL', 0, -14);
        ctx.fillText('★', 0, 0);
        ctx.fillText('DECIDIDOR', 0, 14);
        ctx.restore();

        ctx.strokeStyle = 'rgba(60, 53, 48, 0.15)';
        ctx.lineWidth = 4;
        ctx.strokeRect(0, 0, w, h);
    }

    observeResize() {
        if (typeof ResizeObserver === 'undefined') return;
        this.ro = new ResizeObserver(entries => {
            if (this.revealed || this.destroyed) return;
            const entry = entries[0];
            if (!entry) return;
            const w = Math.round(entry.contentRect.width);
            const h = Math.round(entry.contentRect.height);
            if (w < 2 || h < 2) return;
            if (w === this.canvas.width && h === this.canvas.height) return;
            // Redibujar limpio: mantener el raspado sería redimensionar píxeles borrosos.
            this.canvas.width = w;
            this.canvas.height = h;
            this.drawOverlay();
        });
        this.ro.observe(this.container);
    }

    bindEvents() {
        const canvas = this.canvas;

        this.onPointerDown = (e) => {
            if (this.revealed) return;
            SoundEngine.getAudioContext();
            this.isDrawing = true;
            try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
            const pos = this.getEventPosition(e);
            this.lastX = pos.x;
            this.lastY = pos.y;
            this.scratchTo(pos.x, pos.y, e.clientX, e.clientY);
            e.preventDefault();
        };

        this.onPointerMove = (e) => {
            if (!this.isDrawing || this.revealed) return;
            const pos = this.getEventPosition(e);
            this.scratchTo(pos.x, pos.y, e.clientX, e.clientY);
            e.preventDefault();
        };

        this.onPointerUp = (e) => {
            this.isDrawing = false;
            this.lastX = null;
            this.lastY = null;
            if (e && e.pointerId !== undefined) {
                try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* noop */ }
            }
        };

        canvas.addEventListener('pointerdown', this.onPointerDown);
        canvas.addEventListener('pointermove', this.onPointerMove);
        canvas.addEventListener('pointerup', this.onPointerUp);
        canvas.addEventListener('pointercancel', this.onPointerUp);
        canvas.addEventListener('pointerleave', this.onPointerUp);

        this.onKeyDown = (e) => {
            if (this.revealed) return;
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
                e.preventDefault();
                e.stopPropagation();
                this.revealInstant();
            }
        };
        this.container.addEventListener('keydown', this.onKeyDown);
    }

    getEventPosition(e) {
        const rect = this.canvas.getBoundingClientRect();
        const rw = rect.width || 1;
        const rh = rect.height || 1;
        return {
            x: (e.clientX - rect.left) * (this.canvas.width / rw),
            y: (e.clientY - rect.top) * (this.canvas.height / rh)
        };
    }

    /**
     * Raspado con textura: en vez de una línea de borde perfecto dibuja
     * círculos con jitter a lo largo del trazo, como una moneda sobre papel.
     */
    scratchTo(x, y, clientX, clientY) {
        const ctx = this.ctx;
        const x0 = this.lastX === null ? x : this.lastX;
        const y0 = this.lastY === null ? y : this.lastY;

        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0,0,0,1)';

        const dist = Math.hypot(x - x0, y - y0);
        const steps = Math.max(1, Math.ceil(dist / 4));

        for (let i = 0; i <= steps; i++) {
            const t = steps === 0 ? 1 : i / steps;
            const px = x0 + (x - x0) * t + (Math.random() - 0.5) * 5;
            const py = y0 + (y - y0) * t + (Math.random() - 0.5) * 5;
            const r = 12 + Math.random() * 6;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
        }

        // Motitas sueltas alrededor del trazo: borde granulado
        for (let i = 0; i < 3; i++) {
            const t = Math.random();
            const px = x0 + (x - x0) * t + (Math.random() - 0.5) * 34;
            const py = y0 + (y - y0) * t + (Math.random() - 0.5) * 34;
            ctx.beginPath();
            ctx.arc(px, py, Math.random() * 3.5 + 1, 0, Math.PI * 2);
            ctx.fill();
        }

        this.lastX = x;
        this.lastY = y;

        const now = Date.now();
        if (now - this.lastScratchSound > 60) {
            SoundEngine.playScratch();
            Haptics.tap(6);
            this.lastScratchSound = now;
        }
        if (now - this.lastDust > 45 && particles && Number.isFinite(clientX)) {
            particles.spawnDust(clientX, clientY, 4);
            this.lastDust = now;
        }

        this.checkScratchProgress();
    }

    checkScratchProgress() {
        if (this.checkTimeout) return;
        this.checkTimeout = window.setTimeout(() => {
            this.checkTimeout = null;
            if (this.revealed || this.destroyed) return;

            const w = this.canvas.width;
            const h = this.canvas.height;
            if (w < 2 || h < 2) return;

            let data;
            try {
                data = this.ctx.getImageData(0, 0, w, h).data;
            } catch (_) {
                return;
            }

            let sampled = 0;
            let transparent = 0;
            // Muestrea 1 de cada 4 píxeles (paso de 16 bytes) sobre el canal alfa.
            for (let i = 3; i < data.length; i += 16) {
                sampled++;
                if (data[i] === 0) transparent++;
            }

            if (sampled > 0 && transparent / sampled > 0.4) this.reveal();
        }, 120);
    }

    /** Revelado por teclado: limpia el overlay de una. */
    revealInstant() {
        if (this.revealed) return;
        const ctx = this.ctx;
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        SoundEngine.playScratch();
        this.reveal();
    }

    reveal() {
        if (this.revealed) return;
        this.revealed = true;
        this.isDrawing = false;
        window.clearTimeout(this.checkTimeout);
        this.checkTimeout = null;

        this.canvas.classList.add('fading');
        this.container.classList.add('revealed');
        this.updateAriaLabel();

        window.setTimeout(() => {
            if (this.canvas) this.canvas.style.display = 'none';
        }, Motion.reduced ? 0 : 400);

        if (this.ro) { this.ro.disconnect(); this.ro = null; }
        if (this.onReveal) this.onReveal(this);
    }

    destroy() {
        this.destroyed = true;
        window.clearTimeout(this.checkTimeout);
        if (this.ro) { this.ro.disconnect(); this.ro = null; }
        this.canvas.removeEventListener('pointerdown', this.onPointerDown);
        this.canvas.removeEventListener('pointermove', this.onPointerMove);
        this.canvas.removeEventListener('pointerup', this.onPointerUp);
        this.canvas.removeEventListener('pointercancel', this.onPointerUp);
        this.canvas.removeEventListener('pointerleave', this.onPointerUp);
        this.container.removeEventListener('keydown', this.onKeyDown);
    }
}


// ==========================================================================
// FEATURE: GRILLAS DE RASPADITAS
// ==========================================================================
const ScratchTabController = {
    defaults: {
        'tab-si-no': { a: 'SÍ', b: 'NO' },
        'tab-vos-yo': { a: 'VOS', b: 'YO' }
    },
    grids: {
        'tab-si-no': 'si-no-grid',
        'tab-vos-yo': 'vos-yo-grid'
    },
    pairs: {},
    cards: { 'tab-si-no': [], 'tab-vos-yo': [] },
    firstRevealed: { 'tab-si-no': false, 'tab-vos-yo': false },
    initialized: { 'tab-si-no': false, 'tab-vos-yo': false },

    init() {
        const saved = Store.get(KEYS.pairs, null);
        this.pairs = {
            'tab-si-no': this.sanitizePair(saved && saved['tab-si-no'], this.defaults['tab-si-no']),
            'tab-vos-yo': this.sanitizePair(saved && saved['tab-vos-yo'], this.defaults['tab-vos-yo'])
        };

        this.syncPairInputs();
        this.bindPairEditors();

        $('#reset-si-no').addEventListener('click', () => this.reset('tab-si-no'));
        $('#reset-vos-yo').addEventListener('click', () => this.reset('tab-vos-yo'));
        $('#reveal-si-no').addEventListener('click', () => this.revealAll('tab-si-no'));
        $('#reveal-vos-yo').addEventListener('click', () => this.revealAll('tab-vos-yo'));
    },

    sanitizePair(pair, fallback) {
        const clean = (val, def) => {
            const t = typeof val === 'string' ? val.trim().slice(0, 12) : '';
            return t || def;
        };
        return {
            a: clean(pair && pair.a, fallback.a),
            b: clean(pair && pair.b, fallback.b)
        };
    },

    syncPairInputs() {
        $$('.pair-editor').forEach(editor => {
            const tabId = 'tab-' + editor.dataset.pair;
            const pair = this.pairs[tabId];
            if (!pair) return;
            $('input[data-role="a"]', editor).value = pair.a;
            $('input[data-role="b"]', editor).value = pair.b;
        });
    },

    bindPairEditors() {
        $$('.pair-editor').forEach(editor => {
            const tabId = 'tab-' + editor.dataset.pair;
            let debounce = null;

            $$('input', editor).forEach(input => {
                input.addEventListener('input', () => {
                    window.clearTimeout(debounce);
                    debounce = window.setTimeout(() => {
                        const a = $('input[data-role="a"]', editor).value.trim().slice(0, 12);
                        const b = $('input[data-role="b"]', editor).value.trim().slice(0, 12);
                        if (!a || !b) return; // esperar a que termine de escribir
                        this.pairs[tabId] = { a, b };
                        Store.set(KEYS.pairs, this.pairs);
                        this.reset(tabId, true);
                    }, 500);
                });
            });

            $('[data-action="pair-reset"]', editor).addEventListener('click', () => {
                this.pairs[tabId] = { ...this.defaults[tabId] };
                Store.set(KEYS.pairs, this.pairs);
                this.syncPairInputs();
                this.reset(tabId);
            });
        });
    },

    shuffle(array) {
        const arr = [...array];
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Rand.int(i + 1);
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    },

    buildDeck(tabId) {
        const { a, b } = this.pairs[tabId];
        return this.shuffle([a, b, a, b, a, b]);
    },

    initGrid(tabId) {
        const grid = document.getElementById(this.grids[tabId]);
        if (!grid) return;

        this.cards[tabId].forEach(card => card.destroy());
        this.cards[tabId] = [];
        grid.textContent = '';

        const deck = this.buildDeck(tabId);
        deck.forEach((optionText, idx) => {
            const wrapper = document.createElement('div');
            grid.appendChild(wrapper);

            const card = new ScratchCard(wrapper, optionText, idx, deck.length, (instance) => {
                if (!this.firstRevealed[tabId]) {
                    this.firstRevealed[tabId] = true;
                    const rect = instance.container.getBoundingClientRect();
                    particles.spawn(rect.left + rect.width / 2, rect.top + rect.height / 2, 60);
                    SoundEngine.playStamp();
                    window.setTimeout(() => SoundEngine.playWin(), 140);
                    Haptics.tap([14, 40, 24]);
                    HistoryLog.add(SLUG_BY_TAB[tabId], instance.textOption);
                    announce(`Resultado: ${instance.textOption}`);
                } else {
                    SoundEngine.playClick(1450, 0.08);
                }
            });

            this.cards[tabId].push(card);
        });

        this.initialized[tabId] = true;
    },

    reset(tabId, silent = false) {
        this.firstRevealed[tabId] = false;
        this.initGrid(tabId);
        if (!silent) {
            SoundEngine.playClick(1000);
            announce('Tarjetas reiniciadas');
        }
    },

    revealAll(tabId) {
        const cards = this.cards[tabId];
        if (!cards.length) return;
        cards.forEach((card, i) => {
            window.setTimeout(() => card.revealInstant(), Motion.reduced ? 0 : i * 90);
        });
    },

    ensure(tabId) {
        if (!this.initialized[tabId]) this.initGrid(tabId);
    }
};


// ==========================================================================
// FEATURE: RULETA
// ==========================================================================
const RouletteController = {
    options: [],
    canvas: null,
    ctx: null,
    spinAngle: 0,
    isSpinning: false,
    lastSector: -1,
    removeWinner: false,
    dpr: 1,
    cssSize: 0,
    rafId: null,

    defaultOptions: ['Pizza', 'Hamburguesas', 'Sushi', 'Ensalada', 'Pastas', 'Postre'],
    vintageColors: ['#d95d39', '#4f7c7a', '#e5b25d', '#d18a99', '#86a397', '#8a4f7d', '#526f8d'],

    init() {
        this.canvas = $('#ruleta-canvas');
        if (!this.canvas) return;
        this.ctx = this.canvas.getContext('2d');

        this.removeWinner = Store.get(KEYS.removeWinner, false) === true;
        $('#ruleta-remove-winner').checked = this.removeWinner;

        this.loadOptions();
        this.bindEvents();

        let resizeTimer = null;
        window.addEventListener('resize', () => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(() => { this.resize(); this.render(); }, 120);
        });

        this.resize();
        this.render();
    },

    // --- modelo ------------------------------------------------------------
    normalize(list) {
        if (!Array.isArray(list)) return null;
        const out = [];
        for (const item of list) {
            let text = '';
            let weight = 1;
            if (typeof item === 'string') {
                text = item;
            } else if (item && typeof item === 'object' && typeof item.text === 'string') {
                text = item.text;
                const w = Number(item.weight);
                weight = Number.isFinite(w) ? clamp(Math.round(w), 1, MAX_WEIGHT) : 1;
            }
            text = text.trim().slice(0, 40);
            if (text) out.push({ text, weight });
            if (out.length >= MAX_OPTIONS) break;
        }
        return out;
    },

    loadOptions() {
        const saved = this.normalize(Store.get(KEYS.ruleta, null));
        this.options = (saved && saved.length)
            ? saved
            : this.defaultOptions.map(text => ({ text, weight: 1 }));
        this.renderOptionsList();
    },

    saveOptions() {
        Store.set(KEYS.ruleta, this.options);
        this.render();
    },

    totalWeight() {
        return this.options.reduce((sum, o) => sum + o.weight, 0);
    },

    /** Geometría de cada sector, proporcional a su peso. */
    segments() {
        const total = this.totalWeight();
        if (total <= 0) return [];
        let cursor = 0;
        return this.options.map((opt, idx) => {
            const size = (Math.PI * 2) * (opt.weight / total);
            const seg = { idx, opt, start: cursor, size, mid: cursor + size / 2, end: cursor + size };
            cursor += size;
            return seg;
        });
    },

    /** Índice ganador con probabilidad proporcional al peso. */
    weightedPick() {
        const total = this.totalWeight();
        let r = Rand.float() * total;
        for (let i = 0; i < this.options.length; i++) {
            r -= this.options[i].weight;
            if (r <= 0) return i;
        }
        return this.options.length - 1;
    },

    // --- UI ----------------------------------------------------------------
    hint(message) {
        const el = $('#ruleta-hint');
        el.textContent = message || '';
        el.classList.toggle('visible', Boolean(message));
        if (message) {
            window.clearTimeout(this._hintTimer);
            this._hintTimer = window.setTimeout(() => {
                el.textContent = '';
                el.classList.remove('visible');
            }, 3000);
        }
    },

    findDuplicate(text) {
        const needle = text.trim().toLowerCase();
        return this.options.findIndex(o => o.text.toLowerCase() === needle);
    },

    addOption(rawText, { silent = false } = {}) {
        const text = String(rawText || '').trim().slice(0, 40);
        if (!text) return false;

        if (this.options.length >= MAX_OPTIONS) {
            if (!silent) this.hint(`Máximo ${MAX_OPTIONS} opciones.`);
            return false;
        }

        const dup = this.findDuplicate(text);
        if (dup !== -1) {
            if (!silent) {
                this.hint(`"${this.options[dup].text}" ya está en la lista.`);
                this.flashOption(dup);
            }
            return false;
        }

        this.options.push({ text, weight: 1 });
        this.renderOptionsList();
        this.saveOptions();
        return true;
    },

    flashOption(idx) {
        const li = $$('#ruleta-options-list li')[idx];
        if (!li) return;
        li.classList.remove('flash');
        void li.offsetWidth;
        li.classList.add('flash');
        li.scrollIntoView({ block: 'nearest', behavior: Motion.reduced ? 'auto' : 'smooth' });
    },

    renderOptionsList() {
        const list = $('#ruleta-options-list');
        const empty = $('#ruleta-empty');
        list.textContent = '';

        empty.classList.toggle('hidden', this.options.length > 0);

        this.options.forEach((opt, idx) => {
            const li = document.createElement('li');
            li.dataset.index = String(idx);

            const swatch = document.createElement('span');
            swatch.className = 'opt-swatch';
            swatch.style.background = this.vintageColors[idx % this.vintageColors.length];
            swatch.setAttribute('aria-hidden', 'true');

            // Edición en línea del texto
            const nameInput = document.createElement('input');
            nameInput.type = 'text';
            nameInput.className = 'opt-name';
            nameInput.value = opt.text;
            nameInput.maxLength = 40;
            nameInput.setAttribute('aria-label', `Opción ${idx + 1}`);
            nameInput.addEventListener('input', () => {
                const value = nameInput.value.trim().slice(0, 40);
                if (!value) return;
                this.options[idx].text = value;
                this.saveOptions();
            });
            nameInput.addEventListener('blur', () => {
                if (!nameInput.value.trim()) {
                    nameInput.value = this.options[idx].text;
                }
            });

            // Peso / probabilidad
            const weightWrap = document.createElement('label');
            weightWrap.className = 'opt-weight-wrap';
            weightWrap.title = 'Peso: cuántas veces más probable que una opción de peso 1';

            const weightLabel = document.createElement('span');
            weightLabel.className = 'visually-hidden';
            weightLabel.textContent = `Peso de ${opt.text}`;

            const weightInput = document.createElement('input');
            weightInput.type = 'number';
            weightInput.className = 'opt-weight';
            weightInput.min = '1';
            weightInput.max = String(MAX_WEIGHT);
            weightInput.step = '1';
            weightInput.value = String(opt.weight);
            weightInput.addEventListener('change', () => {
                const w = clamp(Math.round(Number(weightInput.value) || 1), 1, MAX_WEIGHT);
                weightInput.value = String(w);
                this.options[idx].weight = w;
                this.saveOptions();
                pctLabel.textContent = this.percentFor(idx);
                this.updatePercents();
            });

            const pctLabel = document.createElement('span');
            pctLabel.className = 'opt-pct';
            pctLabel.textContent = this.percentFor(idx);

            weightWrap.append(weightLabel, weightInput);

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'btn-delete';
            deleteBtn.setAttribute('aria-label', `Eliminar ${opt.text}`);
            deleteBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>';
            deleteBtn.addEventListener('click', () => this.removeOption(idx));

            li.append(swatch, nameInput, pctLabel, weightWrap, deleteBtn);
            list.appendChild(li);
        });
    },

    percentFor(idx) {
        const total = this.totalWeight();
        if (total <= 0) return '';
        return Math.round((this.options[idx].weight / total) * 100) + '%';
    },

    updatePercents() {
        $$('#ruleta-options-list .opt-pct').forEach((el, idx) => {
            el.textContent = this.percentFor(idx);
        });
    },

    removeOption(idx) {
        this.options.splice(idx, 1);
        this.renderOptionsList();
        this.saveOptions();
        SoundEngine.playClick(900);
    },

    bindEvents() {
        $('#ruleta-add-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const input = $('#ruleta-input');
            if (this.addOption(input.value)) {
                input.value = '';
                SoundEngine.playClick(1500);
            }
            input.focus();
        });

        $('#ruleta-bulk-add').addEventListener('click', () => this.bulkAdd(false));
        $('#ruleta-bulk-replace').addEventListener('click', () => this.bulkAdd(true));

        $('#ruleta-clear-all').addEventListener('click', () => {
            if (this.options.length === 0) return;
            this.options = [];
            this.renderOptionsList();
            this.saveOptions();
            SoundEngine.playClick(800);
            this.hint('Lista vacía.');
        });

        $('#ruleta-reset-defaults').addEventListener('click', () => {
            this.options = this.defaultOptions.map(text => ({ text, weight: 1 }));
            this.renderOptionsList();
            this.saveOptions();
            SoundEngine.playClick(1000);
        });

        $('#ruleta-remove-winner').addEventListener('change', (e) => {
            this.removeWinner = e.target.checked;
            Store.set(KEYS.removeWinner, this.removeWinner);
        });

        $('#ruleta-spin-btn').addEventListener('click', () => this.spin());
    },

    bulkAdd(replace) {
        const textarea = $('#ruleta-bulk-input');
        const parts = textarea.value
            .split(/[\n,;]+/)
            .map(s => s.trim())
            .filter(Boolean);

        if (parts.length === 0) {
            this.hint('Escribí al menos una opción.');
            return;
        }

        if (replace) this.options = [];

        let added = 0;
        let skipped = 0;
        for (const part of parts) {
            if (this.addOptionQuiet(part)) added++; else skipped++;
        }

        this.renderOptionsList();
        this.saveOptions();
        textarea.value = '';
        $('#ruleta-bulk').open = false;
        SoundEngine.playClick(1400);
        this.hint(skipped > 0
            ? `${added} agregadas, ${skipped} omitidas (repetidas o de más).`
            : `${added} opciones agregadas.`);
    },

    addOptionQuiet(rawText) {
        const text = String(rawText || '').trim().slice(0, 40);
        if (!text) return false;
        if (this.options.length >= MAX_OPTIONS) return false;
        if (this.findDuplicate(text) !== -1) return false;
        this.options.push({ text, weight: 1 });
        return true;
    },

    // --- render ------------------------------------------------------------
    /** El tamaño del canvas solo cambia en resize, no en cada frame. */
    resize() {
        if (!this.canvas) return false;
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width < 2) return false;

        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.cssSize = rect.width;

        const px = Math.round(rect.width * this.dpr);
        if (this.canvas.width !== px || this.canvas.height !== px) {
            this.canvas.width = px;
            this.canvas.height = px;
        }
        return true;
    },

    render() {
        if (!this.ctx) return;
        if (!this.cssSize && !this.resize()) return;

        const ctx = this.ctx;
        const size = this.cssSize;
        const center = size / 2;
        const radius = center - 15;

        // setTransform en vez de scale: evita acumular escalas entre frames.
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, size, size);

        if (this.options.length === 0) {
            ctx.save();
            ctx.translate(center, center);
            ctx.fillStyle = '#faf6ee';
            ctx.beginPath();
            ctx.arc(0, 0, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#3c3530';
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.fillStyle = '#7d7065';
            ctx.font = 'bold 15px Outfit, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Agregá opciones', 0, 0);
            ctx.restore();
            return;
        }

        const segs = this.segments();

        ctx.save();
        ctx.translate(center, center);
        ctx.rotate(this.spinAngle);

        segs.forEach(seg => {
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, radius, seg.start, seg.end);
            ctx.closePath();
            ctx.fillStyle = this.vintageColors[seg.idx % this.vintageColors.length];
            ctx.fill();
            ctx.strokeStyle = '#3c3530';
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.save();
            ctx.rotate(seg.mid);
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';

            const color = this.vintageColors[seg.idx % this.vintageColors.length];
            ctx.fillStyle = (color === '#e5b25d') ? '#3c3530' : '#faf6ee';

            // Achicar la tipografía cuando hay muchos sectores.
            const fontSize = clamp(Math.round(radius * seg.size * 0.42), 9, 15);
            ctx.font = `bold ${fontSize}px Outfit, sans-serif`;

            const maxChars = clamp(Math.floor(seg.size * 26), 5, 16);
            let label = seg.opt.text;
            if (label.length > maxChars) label = label.slice(0, maxChars - 1) + '…';

            ctx.fillText(label, radius - 18, 0);
            ctx.restore();
        });

        ctx.restore();

        // Aro exterior
        ctx.strokeStyle = '#3c3530';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(center, center, radius, 0, Math.PI * 2);
        ctx.stroke();

        // Troquelado interior punteado
        ctx.strokeStyle = '#faf6ee';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(center, center, radius - 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Cubo central
        ctx.fillStyle = '#faf6ee';
        ctx.beginPath();
        ctx.arc(center, center, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#3c3530';
        ctx.lineWidth = 3;
        ctx.stroke();
    },

    /** Qué sector está bajo el puntero (arriba) con el ángulo actual. */
    sectorAtPointer(segs) {
        let a = (-Math.PI / 2 - this.spinAngle) % (Math.PI * 2);
        if (a < 0) a += Math.PI * 2;
        for (const seg of segs) {
            if (a >= seg.start && a < seg.end) return seg.idx;
        }
        return segs.length - 1;
    },

    flapIndicator() {
        if (Motion.reduced) return;
        const el = $('#wheel-indicator');
        if (!el || typeof el.animate !== 'function') return;
        el.animate(
            [
                { transform: 'translateX(-50%) rotate(0deg)' },
                { transform: 'translateX(-50%) rotate(-22deg)', offset: 0.25 },
                { transform: 'translateX(-50%) rotate(6deg)', offset: 0.6 },
                { transform: 'translateX(-50%) rotate(0deg)' }
            ],
            { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
    },

    /**
     * Gira con easing hacia un ángulo predeterminado.
     * Elegimos el ganador primero y animamos hasta él, así el puntero
     * siempre queda centrado en el sector y el resultado nunca es ambiguo.
     */
    spin() {
        if (this.isSpinning) return;
        if (this.options.length === 0) {
            this.hint('Agregá opciones antes de girar.');
            $('#ruleta-input').focus();
            return;
        }
        if (this.options.length === 1) {
            this.resolveWinner(0);
            return;
        }

        SoundEngine.getAudioContext();
        this.isSpinning = true;
        $('#ruleta-winner-card').classList.add('hidden');
        $('#ruleta-spin-btn').disabled = true;

        const segs = this.segments();
        const winnerIdx = this.weightedPick();
        const seg = segs[winnerIdx];

        // Aterrizaje dentro del sector, no siempre en el centro exacto.
        const jitter = (Rand.float() - 0.5) * seg.size * 0.66;
        const targetBase = -Math.PI / 2 - (seg.mid + jitter);

        const turns = 5 + Rand.int(3);
        let final = targetBase + turns * Math.PI * 2;
        while (final < this.spinAngle + Math.PI * 6) final += Math.PI * 2;

        const from = this.spinAngle;
        const delta = final - from;
        const duration = Motion.reduced ? 380 : 4200 + Rand.float() * 900;
        const start = performance.now();

        this.lastSector = this.sectorAtPointer(segs);

        const easeOutQuart = t => 1 - Math.pow(1 - t, 4);

        const step = (now) => {
            const t = clamp((now - start) / duration, 0, 1);
            this.spinAngle = from + delta * easeOutQuart(t);

            const sector = this.sectorAtPointer(segs);
            if (sector !== this.lastSector) {
                this.lastSector = sector;
                if (t < 0.995) {
                    SoundEngine.playClick(1000 + sector * 45, 0.09);
                    this.flapIndicator();
                    Haptics.tap(4);
                }
            }

            this.render();

            if (t < 1) {
                this.rafId = requestAnimationFrame(step);
            } else {
                this.spinAngle = final % (Math.PI * 2);
                this.render();
                this.resolveWinner(winnerIdx);
            }
        };

        this.rafId = requestAnimationFrame(step);
    },

    resolveWinner(winnerIdx) {
        this.isSpinning = false;
        $('#ruleta-spin-btn').disabled = false;

        const winner = this.options[winnerIdx];
        if (!winner) return;

        showWinner('ruleta-winner-card', 'ruleta-winner-text', winner.text);
        HistoryLog.add('ruleta', winner.text);

        const rect = this.canvas.getBoundingClientRect();
        particles.spawn(rect.left + rect.width / 2, rect.top + rect.height / 2, 80);

        if (this.removeWinner) {
            this.options.splice(winnerIdx, 1);
            this.renderOptionsList();
            this.saveOptions();
            this.hint(this.options.length === 0
                ? 'Se acabaron las opciones.'
                : `"${winner.text}" salió de la ruleta.`);
        }
    }
};


// ==========================================================================
// FEATURE: DADO 3D
// ==========================================================================
const DiceController = {
    cube: null,
    scene: null,
    shadow: null,
    isRolling: false,
    options: [],
    baseX: 0,
    baseY: 0,
    settleTimer: null,
    defaultOptions: ['Opción A', 'Opción B', 'Opción C', 'Opción D', 'Opción E', 'Opción F'],

    faceRotations: {
        1: { x: 0, y: 0 },       // frente
        2: { x: 0, y: 180 },     // atrás
        3: { x: 0, y: -90 },     // derecha
        4: { x: 0, y: 90 },      // izquierda
        5: { x: -90, y: 0 },     // arriba
        6: { x: 90, y: 0 }       // abajo
    },

    init() {
        this.cube = $('#cube');
        this.scene = $('.dice-scene');
        this.shadow = $('#dice-shadow');
        if (!this.cube) return;

        this.loadOptions();
        this.renderInputsGrid();
        this.updateFacesHTML();
        this.bindEvents();
    },

    normalize(list) {
        if (!Array.isArray(list)) return null;
        const out = [];
        for (let i = 0; i < 6; i++) {
            const raw = list[i];
            const text = typeof raw === 'string' ? raw.trim().slice(0, 20) : '';
            out.push(text || `Opción ${i + 1}`);
        }
        return out;
    },

    loadOptions() {
        const saved = this.normalize(Store.get(KEYS.dice, null));
        this.options = saved || [...this.defaultOptions];
    },

    saveOptions() {
        Store.set(KEYS.dice, this.options);
        this.updateFacesHTML();
    },

    renderInputsGrid() {
        const container = $('#dice-inputs-container');
        container.textContent = '';

        for (let i = 0; i < 6; i++) {
            const row = document.createElement('div');
            row.className = 'dice-option-row';

            const label = document.createElement('span');
            label.className = 'dice-face-label';
            label.setAttribute('aria-hidden', 'true');
            label.textContent = String(i + 1);

            const input = document.createElement('input');
            input.type = 'text';
            input.value = this.options[i] || `Opción ${i + 1}`;
            input.placeholder = `Cara ${i + 1}`;
            input.maxLength = 20;
            input.setAttribute('aria-label', `Cara ${i + 1} del dado`);
            input.addEventListener('input', () => {
                this.options[i] = input.value.trim().slice(0, 20) || `Opción ${i + 1}`;
                this.saveOptions();
            });

            row.append(label, input);
            container.appendChild(row);
        }
    },

    updateFacesHTML() {
        $$('.dice-face', this.cube).forEach(face => {
            const index = parseInt(face.dataset.face, 10);
            const title = $('.face-title', face);
            if (title) title.textContent = this.options[index - 1] || `Opción ${index}`;
        });
    },

    bindEvents() {
        // El listener del botón "por defecto" se registra UNA sola vez.
        // Antes vivía dentro de renderInputsGrid() y se duplicaba en cada render.
        $('#dice-reset-defaults').addEventListener('click', () => {
            this.options = [...this.defaultOptions];
            this.renderInputsGrid();
            this.saveOptions();
            SoundEngine.playClick(1000);
            announce('Caras restauradas');
        });

        $('#dice-roll-btn').addEventListener('click', () => this.roll());
        this.cube.addEventListener('click', () => this.roll());
        this.cube.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
                e.preventDefault();
                this.roll();
            }
        });
    },

    /**
     * Una sola transición hasta la cara ganadora. El resultado se muestra
     * en transitionend, así que nunca aparece con el dado todavía girando.
     */
    roll() {
        if (this.isRolling) return;

        SoundEngine.getAudioContext();
        this.isRolling = true;
        $('#dice-winner-card').classList.add('hidden');
        $('#dice-roll-btn').disabled = true;

        const faceIndex = Rand.int(6) + 1;
        const target = this.faceRotations[faceIndex];

        // baseX/baseY siempre son múltiplos de 360, así el offset de la cara
        // define exactamente qué queda mirando a la cámara.
        this.baseX += (2 + Rand.int(3)) * 360;
        this.baseY += (3 + Rand.int(3)) * 360;

        const finalX = this.baseX + target.x;
        const finalY = this.baseY + target.y;
        const duration = Motion.reduced ? 220 : 1500;

        if (!Motion.reduced) {
            this.scene.classList.remove('hop');
            void this.scene.offsetWidth;
            this.scene.classList.add('hop');
        }

        this.cube.style.transitionDuration = duration + 'ms';
        this.cube.style.transform = `rotateX(${finalX}deg) rotateY(${finalY}deg)`;

        // Golpes de rebote sincronizados con el salto
        if (!Motion.reduced) {
            [0, 380, 700, 950, 1140, 1290].forEach((delay, i) => {
                window.setTimeout(() => {
                    if (this.isRolling) SoundEngine.playDice(150 - i * 12, 0.26 - i * 0.03);
                }, delay);
            });
            Haptics.tap([10, 300, 14, 240, 10]);
        }

        const finish = () => {
            if (!this.isRolling) return;
            this.cube.removeEventListener('transitionend', onEnd);
            window.clearTimeout(this.settleTimer);
            this.resolveRoll(faceIndex);
        };

        const onEnd = (e) => {
            if (e.target !== this.cube || e.propertyName !== 'transform') return;
            finish();
        };

        this.cube.addEventListener('transitionend', onEnd);
        // Red de seguridad si transitionend no dispara (pestaña oculta, etc.)
        this.settleTimer = window.setTimeout(finish, duration + 250);
    },

    resolveRoll(faceIndex) {
        this.isRolling = false;
        $('#dice-roll-btn').disabled = false;
        this.scene.classList.remove('hop');

        const winner = this.options[faceIndex - 1] || `Opción ${faceIndex}`;
        showWinner('dice-winner-card', 'dice-winner-text', winner);
        HistoryLog.add('dado', winner);

        const rect = this.cube.getBoundingClientRect();
        particles.spawn(rect.left + rect.width / 2, rect.top + rect.height / 2, 70);
    }
};


// ==========================================================================
// PESTAÑAS + RUTEO POR HASH
// ==========================================================================
const TabsManager = {
    syncingHash: false,
    current: 'tab-si-no',

    init() {
        const tabs = $$('.nav-tab');

        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                this.switchTab(tab.dataset.tab);
                SoundEngine.playClick(1100, 0.08);
            });

            // Navegación con flechas dentro del tablist (patrón ARIA).
            tab.addEventListener('keydown', (e) => {
                const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
                if (!keys.includes(e.key)) return;
                e.preventDefault();

                const idx = tabs.indexOf(tab);
                let nextIdx = idx;
                if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
                else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = tabs.length - 1;

                const next = tabs[nextIdx];
                this.switchTab(next.dataset.tab);
                next.focus();
            });
        });

        window.addEventListener('hashchange', () => {
            if (this.syncingHash) return;
            const tabId = this.tabFromHash();
            if (tabId) this.switchTab(tabId, { updateHash: false });
        });

        const stored = Store.get(KEYS.tab, null);
        const initial = this.tabFromHash() || (SLUG_BY_TAB[stored] ? stored : null) || 'tab-si-no';
        // replace en la primera carga: no ensuciar el historial del navegador.
        this.switchTab(initial, { replace: true });
    },

    tabFromHash() {
        const slug = (location.hash || '').replace(/^#/, '');
        return TAB_SLUGS[slug] || null;
    },

    switchTab(tabId, { updateHash = true, replace = false } = {}) {
        if (!SLUG_BY_TAB[tabId]) return;
        this.current = tabId;

        $$('.nav-tab').forEach(t => {
            const active = t.dataset.tab === tabId;
            t.classList.toggle('active', active);
            t.setAttribute('aria-selected', String(active));
            t.tabIndex = active ? 0 : -1;
        });

        $$('.tab-content').forEach(panel => {
            const active = panel.id === tabId;
            panel.classList.toggle('active', active);
            panel.hidden = !active;
        });

        Store.set(KEYS.tab, tabId);

        if (updateHash) {
            const slug = SLUG_BY_TAB[tabId];
            if (location.hash !== `#${slug}`) {
                this.syncingHash = true;
                if (replace && window.history && history.replaceState) {
                    history.replaceState(null, '', `#${slug}`);
                    this.syncingHash = false;
                } else {
                    location.hash = slug;
                    window.setTimeout(() => { this.syncingHash = false; }, 0);
                }
            }
        }

        // Inicializadores perezosos
        if (tabId === 'tab-si-no' || tabId === 'tab-vos-yo') {
            ScratchTabController.ensure(tabId);
        } else if (tabId === 'tab-ruleta') {
            // El panel recién se hizo visible: ahora sí tiene medidas.
            requestAnimationFrame(() => {
                RouletteController.resize();
                RouletteController.render();
            });
        }
    }
};


// ==========================================================================
// ATAJOS DE TECLADO
// ==========================================================================
const Shortcuts = {
    init() {
        document.addEventListener('keydown', (e) => {
            // No robar teclas mientras se escribe.
            const el = document.activeElement;
            const typing = el && (
                el.tagName === 'INPUT' ||
                el.tagName === 'TEXTAREA' ||
                el.isContentEditable
            );

            if (e.key === 'Escape') {
                if (HistoryLog.isOpen) { e.preventDefault(); HistoryLog.close(); }
                else if (typing) el.blur();
                return;
            }

            if (HistoryLog.isOpen) { HistoryLog.trapFocus(e); return; }
            if (typing || e.ctrlKey || e.metaKey || e.altKey) return;

            const key = e.key.toLowerCase();

            if (['1', '2', '3', '4'].includes(e.key)) {
                e.preventDefault();
                const order = ['tab-si-no', 'tab-vos-yo', 'tab-ruleta', 'tab-dado'];
                TabsManager.switchTab(order[Number(e.key) - 1]);
                document.getElementById('btn-' + order[Number(e.key) - 1]).focus();
                return;
            }

            if (e.key === ' ' || e.key === 'Spacebar') {
                // En una raspadita, el Espacio lo maneja la tarjeta enfocada.
                if (el && el.classList && el.classList.contains('scratch-card')) return;
                e.preventDefault();
                this.primaryAction();
                return;
            }

            if (key === 'r') {
                e.preventDefault();
                this.resetAction();
                return;
            }

            if (key === 'h') { e.preventDefault(); HistoryLog.toggle(); return; }
            if (key === 'm') { e.preventDefault(); SoundEngine.toggleMute(); return; }
        });
    },

    primaryAction() {
        switch (TabsManager.current) {
            case 'tab-ruleta': RouletteController.spin(); break;
            case 'tab-dado': DiceController.roll(); break;
            case 'tab-si-no': ScratchTabController.revealAll('tab-si-no'); break;
            case 'tab-vos-yo': ScratchTabController.revealAll('tab-vos-yo'); break;
        }
    },

    resetAction() {
        switch (TabsManager.current) {
            case 'tab-si-no': ScratchTabController.reset('tab-si-no'); break;
            case 'tab-vos-yo': ScratchTabController.reset('tab-vos-yo'); break;
            case 'tab-ruleta':
                RouletteController.options = RouletteController.defaultOptions.map(text => ({ text, weight: 1 }));
                RouletteController.renderOptionsList();
                RouletteController.saveOptions();
                SoundEngine.playClick(1000);
                break;
            case 'tab-dado':
                DiceController.options = [...DiceController.defaultOptions];
                DiceController.renderInputsGrid();
                DiceController.saveOptions();
                SoundEngine.playClick(1000);
                break;
        }
    }
};


// ==========================================================================
// ARRANQUE
// ==========================================================================
window.addEventListener('DOMContentLoaded', () => {
    Motion.init();
    SoundEngine.init();

    $('#sound-toggle').addEventListener('click', () => {
        SoundEngine.toggleMute();
        if (!SoundEngine.muted) SoundEngine.playClick(1300);
        announce(SoundEngine.muted ? 'Sonido desactivado' : 'Sonido activado');
    });

    $('#motion-toggle').addEventListener('click', () => {
        Motion.toggle();
        announce(Motion.reduced ? 'Animaciones reducidas' : 'Animaciones activadas');
    });

    particles = new ParticleEngine('confetti-canvas');

    HistoryLog.init();
    ScratchTabController.init();
    RouletteController.init();
    DiceController.init();
    TabsManager.init();
    Shortcuts.init();

    // Copiar resultado
    $$('.btn-copy').forEach(btn => {
        btn.addEventListener('click', async () => {
            const target = document.getElementById(btn.dataset.copyTarget);
            if (!target || !target.textContent) return;
            const ok = await copyText(target.textContent);
            toast(ok ? 'Resultado copiado' : 'No se pudo copiar');
            if (ok) SoundEngine.playClick(1600, 0.08);
        });
    });

    // Service worker: solo en contextos seguros.
    if ('serviceWorker' in navigator &&
        (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('sw.js').catch(err => {
                console.warn('[Decididor] Service worker no registrado.', err);
            });
        });
    }
});

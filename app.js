/* ==========================================================================
   DECIDIDOR - CORE APPLICATION LOGIC (VINTAGE STAMP EDITION)
   ========================================================================== */

// --- SOUND ENGINE (Web Audio API) ---
const SoundEngine = {
    audioCtx: null,
    muted: false,

    init() {
        // Load mute state from localStorage
        const savedMute = localStorage.getItem('decididor_muted');
        if (savedMute !== null) {
            this.muted = savedMute === 'true';
        }
        this.updateToggleButton();
    },

    getAudioContext() {
        if (!this.audioCtx) {
            this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (this.audioCtx.state === 'suspended') {
            this.audioCtx.resume();
        }
        return this.audioCtx;
    },

    toggleMute() {
        this.muted = !this.muted;
        localStorage.setItem('decididor_muted', this.muted);
        this.updateToggleButton();
    },

    updateToggleButton() {
        const btn = document.getElementById('sound-toggle');
        if (!btn) return;
        const iconOn = btn.querySelector('.icon-speaker-on');
        const iconOff = btn.querySelector('.icon-speaker-off');
        const span = btn.querySelector('span');

        if (this.muted) {
            btn.classList.add('muted');
            iconOn.classList.add('hidden');
            iconOff.classList.remove('hidden');
            span.textContent = 'Mutear';
        } else {
            btn.classList.remove('muted');
            iconOn.classList.remove('hidden');
            iconOff.classList.add('hidden');
            span.textContent = 'Sonido';
        }
    },

    // Synthesizes a friction noise for scratchcard scratching
    playScratch() {
        if (this.muted) return;
        const ctx = this.getAudioContext();
        if (!ctx) return;

        const duration = 0.15; // 150ms scraping duration
        const bufferSize = ctx.sampleRate * duration;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        const noise = ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        
        // Emulate irregular friction (random start pitch + pitch deceleration sweep)
        const baseFreq = 950 + Math.random() * 400; 
        filter.frequency.setValueAtTime(baseFreq, ctx.currentTime);
        filter.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, ctx.currentTime + duration);
        filter.Q.setValueAtTime(1.1, ctx.currentTime); // Low Q = wider band = gritty paper scrape feel

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);

        noise.start();
    },

    // Synthesizes a quick clean tick for roulette spinning
    playClick(frequency = 1100) {
        if (this.muted) return;
        const ctx = this.getAudioContext();
        if (!ctx) return;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(frequency, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(frequency * 0.45, ctx.currentTime + 0.03);

        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.03);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start();
        osc.stop(ctx.currentTime + 0.04);
    },

    // Synthesizes a low-pitch rumble bounce for the 3D dice
    playDice() {
        if (this.muted) return;
        const ctx = this.getAudioContext();
        if (!ctx) return;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(130, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(35, ctx.currentTime + 0.08);

        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start();
        osc.stop(ctx.currentTime + 0.09);
    },

    // Synthesizes a nice retro arpeggio for victory celebrations
    playWin() {
        if (this.muted) return;
        const ctx = this.getAudioContext();
        if (!ctx) return;

        const now = ctx.currentTime;
        const notes = [440.00, 554.37, 659.25, 880.00]; // A4, C#5, E5, A5 (major vintage vibe)

        notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.08);

            gain.gain.setValueAtTime(0, now);
            gain.gain.linearRampToValueAtTime(0.08, now + idx * 0.08 + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.22);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(now + idx * 0.08);
            osc.stop(now + idx * 0.08 + 0.25);
        });
    }
};

// --- CONFETTI PARTICLE SYSTEM (Vintage Tones) ---
class ConfettiEngine {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        this.particles = [];
        this.active = false;

        window.addEventListener('resize', () => this.resizeCanvas());
        this.resizeCanvas();
    }

    resizeCanvas() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
    }

    spawn(x, y, count = 75) {
        // Pastel colors matching our vintage style palette
        const colors = ['#d95d39', '#4f7c7a', '#e5b25d', '#d18a99', '#86a397', '#8a4f7d'];
        const spawnX = x !== undefined ? x : window.innerWidth / 2;
        const spawnY = y !== undefined ? y : window.innerHeight / 3;

        for (let i = 0; i < count; i++) {
            this.particles.push({
                x: spawnX,
                y: spawnY,
                radius: Math.random() * 5 + 4,
                color: colors[Math.floor(Math.random() * colors.length)],
                vx: (Math.random() - 0.5) * 14,
                vy: (Math.random() - 0.75) * 14 - 3,
                gravity: 0.25,
                rotation: Math.random() * 360,
                rotationSpeed: (Math.random() - 0.5) * 6,
                opacity: 1.0,
                decay: Math.random() * 0.012 + 0.008
            });
        }

        if (!this.active) {
            this.active = true;
            this.loop();
        }
    }

    loop() {
        if (!this.active) return;
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vy += p.gravity;
            p.vx *= 0.98;
            p.rotation += p.rotationSpeed;
            p.opacity -= p.decay;

            if (p.opacity <= 0 || p.y > this.canvas.height) {
                this.particles.splice(i, 1);
                continue;
            }

            this.ctx.save();
            this.ctx.translate(p.x, p.y);
            this.ctx.rotate((p.rotation * Math.PI) / 180);
            this.ctx.fillStyle = p.color;
            this.ctx.globalAlpha = p.opacity;

            // Render shapes
            if (i % 3 === 0) {
                this.ctx.fillRect(-p.radius, -p.radius / 2, p.radius * 2, p.radius);
            } else if (i % 3 === 1) {
                this.ctx.beginPath();
                this.ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
                this.ctx.fill();
            } else {
                this.ctx.beginPath();
                this.ctx.moveTo(0, -p.radius);
                this.ctx.lineTo(p.radius, p.radius);
                this.ctx.lineTo(-p.radius, p.radius);
                this.ctx.closePath();
                this.ctx.fill();
            }

            this.ctx.restore();
        }

        if (this.particles.length === 0) {
            this.active = false;
        } else {
            requestAnimationFrame(() => this.loop());
        }
    }
}

// Global Confetti
let confetti;


// ==========================================================================
// COMPONENT: SCRATCH CARD (POSTAGE STAMP DESIGN)
// ==========================================================================
class ScratchCard {
    constructor(container, textOption, onScratchCallback) {
        this.container = container;
        this.textOption = textOption;
        this.onScratchCallback = onScratchCallback;
        this.revealed = false;
        this.isDrawing = false;
        this.lastX = null;
        this.lastY = null;
        this.lastScratchSoundTime = 0;

        this.initDOM();
        this.initCanvas();
        this.bindEvents();
    }

    initDOM() {
        this.container.innerHTML = '';
        this.container.className = 'scratch-card';

        // Hidden option underlay
        const underlay = document.createElement('div');
        underlay.className = 'scratch-card-underlay';
        
        const resultText = document.createElement('div');
        resultText.className = `scratch-result ${this.textOption.toLowerCase()}`;
        resultText.textContent = this.textOption;
        underlay.appendChild(resultText);

        // Scratch canvas overlay
        const canvas = document.createElement('canvas');
        canvas.className = 'scratch-card-canvas';
        
        this.container.appendChild(underlay);
        this.container.appendChild(canvas);

        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
    }

    initCanvas() {
        // Set canvas resolutions matching display bounding box exactly (non-zero bounds)
        const rect = this.container.getBoundingClientRect();
        this.canvas.width = rect.width || 250;
        this.canvas.height = rect.height || 170;

        this.drawOverlay();
    }

    drawOverlay() {
        const w = this.canvas.width;
        const h = this.canvas.height;
        const ctx = this.ctx;

        // Draw kraft brown envelope paper background
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#d2c0aa');
        grad.addColorStop(0.5, '#c5af95');
        grad.addColorStop(1, '#b79f82');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Draw paper fibrous grain textures
        ctx.fillStyle = 'rgba(60, 53, 48, 0.08)';
        for (let i = 0; i < 45; i++) {
            const sx = Math.random() * w;
            const sy = Math.random() * h;
            const sr = Math.random() * 1.5 + 0.4;
            ctx.beginPath();
            ctx.arc(sx, sy, sr, 0, Math.PI * 2);
            ctx.fill();
        }

        // Draw postal cancellation postmark in faded sepia ink
        ctx.strokeStyle = 'rgba(60, 53, 48, 0.45)';
        ctx.lineWidth = 1.8;
        
        ctx.save();
        ctx.translate(w / 2, h / 2);

        // Scale stamp dynamically to fit smaller canvases on mobile viewports
        const stampScale = Math.min(w / 250, h / 170, 1.0);
        ctx.scale(stampScale, stampScale);

        // Wavy postal cancellation lines
        const waveWidth = w / stampScale;
        ctx.beginPath();
        for (let lineY = -35; lineY <= 35; lineY += 16) {
            ctx.moveTo(-waveWidth / 2 + 15, lineY);
            ctx.bezierCurveTo(-waveWidth / 4, lineY - 8, -waveWidth / 4, lineY + 8, -52, lineY);
            ctx.moveTo(52, lineY);
            ctx.bezierCurveTo(waveWidth / 4, lineY - 8, waveWidth / 4, lineY + 8, waveWidth / 2 - 15, lineY);
        }
        ctx.stroke();

        // Circular postmarks
        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 47, 0, Math.PI * 2);
        ctx.stroke();

        // Ink stamp text details
        ctx.fillStyle = 'rgba(60, 53, 48, 0.55)';
        ctx.font = '800 9px Outfit, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('POSTAL', 0, -14);
        ctx.fillText('★', 0, 0);
        ctx.fillText('DECIDIDOR', 0, 14);

        ctx.restore();

        // Draw outer card boundary frame
        ctx.strokeStyle = 'rgba(60, 53, 48, 0.15)';
        ctx.lineWidth = 4;
        ctx.strokeRect(0, 0, w, h);
    }

    bindEvents() {
        const canvas = this.canvas;

        const startDrawing = (e) => {
            if (this.revealed) return;
            SoundEngine.getAudioContext();
            this.isDrawing = true;
            const pos = this.getEventPosition(e);
            this.lastX = pos.x;
            this.lastY = pos.y;
            this.scratch(pos.x, pos.y);
            e.preventDefault();
        };

        const draw = (e) => {
            if (!this.isDrawing || this.revealed) return;
            const pos = this.getEventPosition(e);
            this.scratch(pos.x, pos.y);
            e.preventDefault();
        };

        const stopDrawing = () => {
            this.isDrawing = false;
            this.lastX = null;
            this.lastY = null;
        };

        // Pointer event mappings
        canvas.addEventListener('mousedown', startDrawing);
        canvas.addEventListener('mousemove', draw);
        window.addEventListener('mouseup', stopDrawing);

        canvas.addEventListener('touchstart', startDrawing, { passive: false });
        canvas.addEventListener('touchmove', draw, { passive: false });
        window.addEventListener('touchend', stopDrawing);
    }

    getEventPosition(e) {
        const rect = this.canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        
        // Safety check to handle edge case size calculations
        const renderedWidth = rect.width || 1;
        const renderedHeight = rect.height || 1;
        
        return {
            x: (clientX - rect.left) * (this.canvas.width / renderedWidth),
            y: (clientY - rect.top) * (this.canvas.height / renderedHeight)
        };
    }

    scratch(x, y) {
        const ctx = this.ctx;
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        if (this.lastX !== null && this.lastY !== null) {
            ctx.moveTo(this.lastX, this.lastY);
        } else {
            ctx.moveTo(x, y);
        }
        ctx.lineTo(x, y);
        ctx.lineWidth = 32; // Scratch brush diameter
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();

        this.lastX = x;
        this.lastY = y;

        // Play scratch friction sound effects, throttled
        const now = Date.now();
        if (now - this.lastScratchSoundTime > 60) {
            SoundEngine.playScratch();
            this.lastScratchSoundTime = now;
        }

        // Throttle check
        this.checkScratchProgress();
    }

    checkScratchProgress() {
        if (this.checkTimeout) return;
        
        this.checkTimeout = setTimeout(() => {
            this.checkTimeout = null;
            
            const w = this.canvas.width;
            const h = this.canvas.height;
            const imgData = this.ctx.getImageData(0, 0, w, h);
            const data = imgData.data;
            const totalPixels = w * h;
            let transparentPixels = 0;

            // Sample every 4th pixel alpha value for speed
            for (let i = 3; i < data.length; i += 16) {
                if (data[i] === 0) {
                    transparentPixels += 4;
                }
            }

            const ratio = transparentPixels / totalPixels;
            if (ratio > 0.40) { // Reveal threshold (40% cleared)
                this.reveal();
            }
        }, 120);
    }

    reveal() {
        if (this.revealed) return;
        this.revealed = true;
        this.isDrawing = false;
        
        this.canvas.classList.add('fading');
        this.container.classList.add('revealed');
        
        setTimeout(() => {
            this.canvas.style.display = 'none';
        }, 400);

        if (this.onScratchCallback) {
            this.onScratchCallback(this.container);
        }
    }
}


// ==========================================================================
// FEATURE: SCRATCH GRIDS (LAZY TABS INITIALIZER)
// ==========================================================================
const ScratchTabController = {
    siNoList: ['SÍ', 'NO', 'SÍ', 'NO', 'SÍ', 'NO'],
    vosYoList: ['VOS', 'YO', 'VOS', 'YO', 'VOS', 'YO'],
    firstRevealed: { 'tab-si-no': false, 'tab-vos-yo': false },
    initialized: { 'tab-si-no': false, 'tab-vos-yo': false },

    init() {
        // Set up restart actions
        document.getElementById('reset-si-no').addEventListener('click', () => {
            SoundEngine.playClick(1000);
            this.firstRevealed['tab-si-no'] = false;
            this.resetGrid('si-no-grid', this.siNoList, 'tab-si-no');
        });

        document.getElementById('reset-vos-yo').addEventListener('click', () => {
            SoundEngine.playClick(1000);
            this.firstRevealed['tab-vos-yo'] = false;
            this.resetGrid('vos-yo-grid', this.vosYoList, 'tab-vos-yo');
        });
    },

    shuffle(array) {
        const arr = [...array];
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    },

    initGrid(gridId, sourceOptions, tabId) {
        const grid = document.getElementById(gridId);
        grid.innerHTML = '';
        
        const shuffled = this.shuffle(sourceOptions);
        
        shuffled.forEach(optionText => {
            const cardWrapper = document.createElement('div');
            grid.appendChild(cardWrapper);
            
            // Instantiate card
            new ScratchCard(cardWrapper, optionText, (cardDOM) => {
                if (!this.firstRevealed[tabId]) {
                    this.firstRevealed[tabId] = true;
                    SoundEngine.playWin();
                    
                    const rect = cardDOM.getBoundingClientRect();
                    confetti.spawn(rect.left + rect.width / 2, rect.top + rect.height / 2, 60);
                } else {
                    SoundEngine.playClick(1450);
                }
            });
        });

        this.initialized[tabId] = true;
    },

    resetGrid(gridId, sourceOptions, tabId) {
        this.initialized[tabId] = false;
        this.initGrid(gridId, sourceOptions, tabId);
    }
};


// ==========================================================================
// FEATURE: VINTAGE RULETA WHEEL
// ==========================================================================
const RouletteController = {
    options: [],
    canvas: null,
    ctx: null,
    spinAngle: 0,
    spinVelocity: 0,
    isSpinning: false,
    lastSector: -1,
    defaultOptions: ['Pizza', 'Hamburguesas', 'Sushi', 'Ensalada', 'Pastas', 'Postre'],
    // Vintage pastel ink colors
    vintageColors: ['#d95d39', '#4f7c7a', '#e5b25d', '#d18a99', '#86a397', '#8a4f7d', '#526f8d'],

    init() {
        this.canvas = document.getElementById('ruleta-canvas');
        this.ctx = this.canvas.getContext('2d');

        this.loadOptions();
        this.bindEvents();
        this.drawWheel();
        
        window.addEventListener('resize', () => this.drawWheel());
    },

    loadOptions() {
        const saved = localStorage.getItem('decididor_ruleta_options');
        if (saved) {
            this.options = JSON.parse(saved);
        } else {
            this.options = [...this.defaultOptions];
        }
        this.renderOptionsList();
    },

    saveOptions() {
        localStorage.setItem('decididor_ruleta_options', JSON.stringify(this.options));
        this.drawWheel();
    },

    renderOptionsList() {
        const container = document.getElementById('ruleta-options-list');
        container.innerHTML = '';
        this.options.forEach((opt, idx) => {
            const li = document.createElement('li');
            
            const span = document.createElement('span');
            span.textContent = opt;
            li.appendChild(span);

            const deleteBtn = document.createElement('button');
            deleteBtn.className = 'btn-delete';
            deleteBtn.setAttribute('aria-label', `Eliminar ${opt}`);
            deleteBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                </svg>
            `;
            deleteBtn.addEventListener('click', () => this.removeOption(idx));
            li.appendChild(deleteBtn);

            container.appendChild(li);
        });
    },

    bindEvents() {
        const form = document.getElementById('ruleta-add-form');
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const input = document.getElementById('ruleta-input');
            const val = input.value.trim();
            if (val) {
                this.options.push(val);
                input.value = '';
                this.renderOptionsList();
                this.saveOptions();
                SoundEngine.playClick(1500);
            }
        });

        document.getElementById('ruleta-clear-all').addEventListener('click', () => {
            this.options = [];
            this.renderOptionsList();
            this.saveOptions();
            SoundEngine.playClick(800);
        });

        document.getElementById('ruleta-reset-defaults').addEventListener('click', () => {
            this.options = [...this.defaultOptions];
            this.renderOptionsList();
            this.saveOptions();
            SoundEngine.playClick(1000);
        });

        document.getElementById('ruleta-spin-btn').addEventListener('click', () => this.spin());
    },

    removeOption(idx) {
        this.options.splice(idx, 1);
        this.renderOptionsList();
        this.saveOptions();
        SoundEngine.playClick(900);
    },

    drawWheel() {
        if (!this.canvas) return;

        const dpr = window.devicePixelRatio || 1;
        const rect = this.canvas.getBoundingClientRect();
        
        // Prevent drawing on 0 sized element
        if (rect.width === 0 || rect.height === 0) return;

        this.canvas.width = rect.width * dpr;
        this.canvas.height = rect.height * dpr;
        
        const ctx = this.ctx;
        ctx.scale(dpr, dpr);

        const w = rect.width;
        const h = rect.height;
        const center = w / 2;
        const radius = center - 15;

        ctx.clearRect(0, 0, w, h);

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
            ctx.fillText('Escribe Opciones', 0, 0);
            ctx.restore();
            return;
        }

        const arcSize = (Math.PI * 2) / this.options.length;

        ctx.save();
        ctx.translate(center, center);
        ctx.rotate(this.spinAngle);

        // Draw sectors
        this.options.forEach((opt, idx) => {
            const currentArc = idx * arcSize;
            
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, radius, currentArc, currentArc + arcSize);
            ctx.closePath();
            
            ctx.fillStyle = this.vintageColors[idx % this.vintageColors.length];
            ctx.fill();
            
            ctx.strokeStyle = '#3c3530';
            ctx.lineWidth = 2;
            ctx.stroke();

            // Text labels
            ctx.save();
            ctx.rotate(currentArc + arcSize / 2);
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            
            ctx.fillStyle = '#faf6ee'; // Faded warm text color inside slices
            
            // Set contrasting dark text on lighter yellow slice
            const hexColor = this.vintageColors[idx % this.vintageColors.length];
            if (hexColor === '#e5b25d') { // mustard
                ctx.fillStyle = '#3c3530';
            }

            ctx.font = 'bold 13px Outfit, sans-serif';
            
            let displayVal = opt;
            if (displayVal.length > 12) displayVal = displayVal.substring(0, 10) + '..';
            
            ctx.fillText(displayVal, radius - 20, 0);
            ctx.restore();
        });

        ctx.restore();

        // Draw outer thick casing ring
        ctx.strokeStyle = '#3c3530';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(center, center, radius, 0, Math.PI * 2);
        ctx.stroke();

        // Draw inner dashed stamp-like casing inside outer ring
        ctx.strokeStyle = '#faf6ee';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(center, center, radius - 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]); // Reset dash

        // Draw central hub
        ctx.fillStyle = '#faf6ee';
        ctx.beginPath();
        ctx.arc(center, center, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#3c3530';
        ctx.lineWidth = 3;
        ctx.stroke();
    },

    spin() {
        if (this.isSpinning || this.options.length === 0) return;
        
        SoundEngine.getAudioContext();
        this.isSpinning = true;
        document.getElementById('ruleta-winner-card').classList.add('hidden');
        document.getElementById('ruleta-spin-btn').disabled = true;

        this.spinVelocity = 0.28 + Math.random() * 0.25;
        this.lastSector = -1;

        this.animateSpin();
    },

    animateSpin() {
        if (!this.isSpinning) return;

        const friction = 0.983;
        this.spinAngle += this.spinVelocity;
        this.spinVelocity *= friction;

        const totalSegments = this.options.length;
        const segmentAngle = (Math.PI * 2) / totalSegments;
        
        let normalizedAngle = (-Math.PI / 2 - this.spinAngle) % (Math.PI * 2);
        if (normalizedAngle < 0) normalizedAngle += Math.PI * 2;
        const currentSector = Math.floor(normalizedAngle / segmentAngle);

        if (currentSector !== this.lastSector && this.spinVelocity > 0.01) {
            const clickPitch = 1000 + (currentSector * 50);
            SoundEngine.playClick(clickPitch);
            this.lastSector = currentSector;
        }

        this.drawWheel();

        if (this.spinVelocity < 0.0012) {
            this.resolveWinner();
        } else {
            requestAnimationFrame(() => this.animateSpin());
        }
    },

    resolveWinner() {
        this.isSpinning = false;
        this.spinVelocity = 0;
        document.getElementById('ruleta-spin-btn').disabled = false;

        const totalSegments = this.options.length;
        const segmentAngle = (Math.PI * 2) / totalSegments;
        let finalPointerAngle = (-Math.PI / 2 - this.spinAngle) % (Math.PI * 2);
        if (finalPointerAngle < 0) finalPointerAngle += Math.PI * 2;
        const winnerIdx = Math.floor(finalPointerAngle / segmentAngle);

        const winner = this.options[winnerIdx];
        
        const display = document.getElementById('ruleta-winner-card');
        const text = document.getElementById('ruleta-winner-text');
        text.textContent = winner;
        display.classList.remove('hidden');

        SoundEngine.playWin();
        
        const wheelDOM = this.canvas.getBoundingClientRect();
        confetti.spawn(wheelDOM.left + wheelDOM.width / 2, wheelDOM.top + wheelDOM.height / 2, 80);
    }
};


// ==========================================================================
// FEATURE: 3D DADO
// ==========================================================================
const DiceController = {
    cube: null,
    isRolling: false,
    options: [],
    defaultOptions: ['Opción A', 'Opción B', 'Opción C', 'Opción D', 'Opción E', 'Opción F'],
    currentX: 0,
    currentY: 0,
    faceRotations: {
        1: { x: 0, y: 0 },       // Front
        2: { x: 0, y: 180 },     // Back
        3: { x: 0, y: -90 },     // Right
        4: { x: 0, y: 90 },      // Left
        5: { x: -90, y: 0 },     // Top
        6: { x: 90, y: 0 }       // Bottom
    },

    init() {
        this.cube = document.getElementById('cube');
        this.loadOptions();
        this.bindEvents();
        this.updateFacesHTML();
    },

    loadOptions() {
        const saved = localStorage.getItem('decididor_dice_options');
        if (saved) {
            this.options = JSON.parse(saved);
        } else {
            this.options = [...this.defaultOptions];
        }
        this.renderInputsGrid();
    },

    saveOptions() {
        localStorage.setItem('decididor_dice_options', JSON.stringify(this.options));
        this.updateFacesHTML();
    },

    renderInputsGrid() {
        const container = document.getElementById('dice-inputs-container');
        container.innerHTML = '';
        
        for (let i = 0; i < 6; i++) {
            const val = this.options[i] || `Opción ${i + 1}`;
            
            const div = document.createElement('div');
            div.className = 'dice-option-row';
            
            const label = document.createElement('span');
            label.className = 'dice-face-label';
            label.textContent = i + 1;
            div.appendChild(label);

            const input = document.createElement('input');
            input.type = 'text';
            input.value = val;
            input.placeholder = `Cara ${i + 1}`;
            input.maxLength = 20;
            input.addEventListener('input', (e) => {
                this.options[i] = e.target.value.trim() || `Opción ${i + 1}`;
                this.saveOptions();
            });
            div.appendChild(input);

            container.appendChild(div);
        }

        document.getElementById('dice-reset-defaults').addEventListener('click', () => {
            this.options = [...this.defaultOptions];
            this.renderInputsGrid();
            this.saveOptions();
            SoundEngine.playClick(1000);
        });
    },

    updateFacesHTML() {
        const faces = this.cube.querySelectorAll('.dice-face');
        faces.forEach(face => {
            const index = parseInt(face.dataset.face);
            const title = face.querySelector('.face-title');
            if (title) {
                title.textContent = this.options[index - 1] || `Opción ${index}`;
            }
        });
    },

    bindEvents() {
        document.getElementById('dice-roll-btn').addEventListener('click', () => this.roll());
        this.cube.addEventListener('click', () => this.roll());
    },

    roll() {
        if (this.isRolling) return;
        
        SoundEngine.getAudioContext();
        this.isRolling = true;
        document.getElementById('dice-winner-card').classList.add('hidden');
        document.getElementById('dice-roll-btn').disabled = true;

        this.cube.classList.add('rolling');

        let bounceCount = 0;
        const soundInterval = setInterval(() => {
            if (bounceCount < 6) {
                SoundEngine.playDice();
                bounceCount++;
            } else {
                clearInterval(soundInterval);
            }
        }, 180);

        setTimeout(() => {
            clearInterval(soundInterval);
            this.resolveRoll();
        }, 1200);
    },

    resolveRoll() {
        this.cube.classList.remove('rolling');
        
        const faceIndex = Math.floor(Math.random() * 6) + 1;
        const targetRotations = this.faceRotations[faceIndex];

        const extraSpins = 3 + Math.floor(Math.random() * 3);
        this.currentX += extraSpins * 360;
        this.currentY += extraSpins * 360;

        const finalX = this.currentX + targetRotations.x;
        const finalY = this.currentY + targetRotations.y;

        this.cube.style.transform = `rotateX(${finalX}deg) rotateY(${finalY}deg)`;

        setTimeout(() => {
            const winnerText = this.options[faceIndex - 1] || `Opción ${faceIndex}`;
            
            const display = document.getElementById('dice-winner-card');
            const text = document.getElementById('dice-winner-text');
            text.textContent = winnerText;
            display.classList.remove('hidden');

            SoundEngine.playWin();
            
            const diceDOM = this.cube.getBoundingClientRect();
            confetti.spawn(diceDOM.left + diceDOM.width / 2, diceDOM.top + diceDOM.height / 2, 70);

            this.isRolling = false;
            document.getElementById('dice-roll-btn').disabled = false;
        }, 600);
    }
};


// ==========================================================================
// TAB VIEW MANAGER (LAZY GRIDS LOAD TRIGGERS)
// ==========================================================================
const TabsManager = {
    init() {
        const tabs = document.querySelectorAll('.nav-tab');
        
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const target = tab.dataset.tab;
                this.switchTab(target);
                SoundEngine.playClick(1100);
            });
        });
    },

    switchTab(tabId) {
        // Deactivate other tabs
        document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => {
            c.classList.remove('active');
        });

        // Activate active tab
        const activeTabButton = document.querySelector(`[data-tab="${tabId}"]`);
        if (activeTabButton) activeTabButton.classList.add('active');

        const activeContent = document.getElementById(tabId);
        if (activeContent) {
            activeContent.classList.add('active');
        }

        // TRIGGER LAZY INITIALIZERS
        if (tabId === 'tab-si-no' && !ScratchTabController.initialized['tab-si-no']) {
            ScratchTabController.initGrid('si-no-grid', ScratchTabController.siNoList, 'tab-si-no');
        }
        else if (tabId === 'tab-vos-yo' && !ScratchTabController.initialized['tab-vos-yo']) {
            ScratchTabController.initGrid('vos-yo-grid', ScratchTabController.vosYoList, 'tab-vos-yo');
        }
        else if (tabId === 'tab-ruleta') {
            RouletteController.drawWheel();
        }
    }
};


// ==========================================================================
// APP INITIALIZATION
// ==========================================================================
window.addEventListener('DOMContentLoaded', () => {
    // Sound systems init
    SoundEngine.init();
    document.getElementById('sound-toggle').addEventListener('click', () => {
        SoundEngine.toggleMute();
    });

    // Confetti init
    confetti = new ConfettiEngine('confetti-canvas');

    // Modules activation
    ScratchTabController.init();
    RouletteController.init();
    DiceController.init();
    TabsManager.init();

    // Trigger initial tab active state
    TabsManager.switchTab('tab-si-no');
});

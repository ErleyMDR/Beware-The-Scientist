/**
 * Game - Lógica Principal, Loop de Jogo e Gerenciamento de Cena
 */

class Game {
    constructor(canvas, textures, models, config = new GameConfig()) {
        const hasTitleScreen = Boolean(typeof document !== "undefined" && document.getElementById("title-screen"));
        this.state = hasTitleScreen ? "TITLE" : "PLAYING";
        this.hudVisible = true;
        this.debugMode = false;
        this.monsterChaseEnabled = true;
        this._fpsFrameCount = 0;
        this._fpsElapsedMs = 0;
        this._currentFPS = 0;
        this.gameOverDisplayed = false;
        this.gameWinDisplayed = false;
        this.canvas = canvas;
        this.monsterSubtitle = document.getElementById("monster-subtitle");
        this.monsterSpeechCooldown = 0;
        this.monsterTerms = ["Flood Fill", "Bresenham", "Set Pixel", "Rasterização", "Viewport", "Textura"];
        this.nextMonsterTermIndex = 0;
        this.monsterSubtitleTime = 0;
        this.monsterUtterance = null;
        this.config = config;

        this.backgroundMusic = new Audio("src/assets/sound/fim-de-semestre.ogg");
        this.backgroundMusic.loop = true;
        this.backgroundMusic.volume = 0.45;
        this.canvas.addEventListener("click", () => this.playBackgroundMusic());

        this.captureSound = new Audio("src/assets/sound/fahhhhh.mp3");
        this.captureLaugh = new Audio("src/assets/sound/risada-professor.wav");
        this.captureSound.addEventListener("ended", () => {
            if (this.state !== "GAME_OVER") return;
            this.captureLaugh.currentTime = 0;
            this.captureLaugh.play().catch(error => console.warn("Falha ao tocar risada do professor", error));
        });
        this.winJingle = new Audio("src/assets/sound/ShiftComplete.ogg")
        this.jinglePlayed = false;

        this.renderer = new WebGLRenderer(this.canvas, textures, models);
        this.renderer.setAmbientLight(this.config.lighting.ambient.color);

        this.camera = new FPSCamera(this.canvas, this.config.player, this.config.camera);
        this.player = new Player(this.camera, this.config.player, this.config.lighting.flashlight);

        // Matriz de projeção perspectiva
        this.projectionMatrix = Mat4.create();

        // Gera o interior procedural do labirinto mantendo as bordas do GameConfig intactas
        const runtimeEnvironment = this._generateProceduralEnvironment(this.config.environment);

        // Define posições aleatórias para os coletáveis dentro dos limites do Floor (evitando paredes procedurais)
        const runtimeObjectives = this._generateRandomCollectibles(
            this.config.objectives,
            runtimeEnvironment
        );

        // O Mundo cuida das entidades do cenário, seus buffers e seu desenho!
        this.world = new World(this.renderer, this, models, runtimeEnvironment, runtimeObjectives, this.config.monster);

        this.lastTime = 0;
        this._setupEvents();
        this.updateSlidesHUD();
        this.updateFlashlightHUD();

        if (typeof window !== "undefined") {
            window.__activeGame = this;
            if (window.__startGameRequested && this.state === "TITLE") {
                this.startGameplay();
            }
        }
    }

    /**
     * Cria uma cópia de runtime de environmentConfig com o interior do labirinto
     * gerado proceduralmente (mantendo GameConfig estático e todas as bordas intactas).
     */
    _generateProceduralEnvironment(environmentConfig = {}) {
        const maze = environmentConfig.maze;
        if (
            !maze ||
            maze.procedural === false ||
            !Array.isArray(maze.layout) ||
            maze.layout.length < 3 ||
            typeof World === "undefined" ||
            typeof World.generateProceduralMazeLayout !== "function"
        ) {
            return environmentConfig;
        }

        const protectedPositions = [];
        if (this.config.player?.initialPosition) {
            protectedPositions.push(this.config.player.initialPosition);
        }
        if (this.config.monster?.initialPosition) {
            protectedPositions.push(this.config.monster.initialPosition);
        }
        if (Array.isArray(environmentConfig.pillars)) {
            for (const p of environmentConfig.pillars) {
                if (p && p.position) protectedPositions.push(p.position);
            }
        }

        const proceduralLayout = World.generateProceduralMazeLayout(maze.layout, {
            cellSize: maze.cellSize ?? 10,
            braidFactor: maze.braidFactor ?? 0.3,
            protectedWorldPositions: protectedPositions
        });

        return {
            ...environmentConfig,
            maze: {
                ...maze,
                layout: proceduralLayout
            }
        };
    }

    /**
     * Gera coletáveis em posições aleatórias dentro dos limites da extensão do Floor.
     * Utiliza os parâmetros do template configurado em GameConfig.
     */
    _generateRandomCollectibles(objectivesConfig = {}, environmentConfig = {}) {
        const requiredCount = objectivesConfig.totalRequiredSlides ?? 8;
        const template = objectivesConfig.collectibles?.[0] ?? {
            id: 1,
            dimensions: [1.25, 1.0],
            initialPosition: [3, 1.5, -5],
            triggerRadius: 0.8,
            emissiveColor: [0.7, 0.85, 1.0],
            emissiveIntensity: 0.6,
            rotationSpeed: 1.2,
            floatSpeed: 2.0,
            floatAmplitude: 0.3
        };

        // Extensão do Floor: [-floorHalf, +floorHalf] nos eixos X e Z
        const floorSize = environmentConfig.floor?.size ?? 60;
        const floorHalf = floorSize / 2;
        const triggerRadius = template.triggerRadius ?? 0.8;
        const width = template.dimensions?.[0] ?? 1.25;
        const edgeMargin = Math.max(triggerRadius + width, Math.min(5.0, floorHalf * 0.2));
        const maxFloorRadius = Math.max(1.0, floorHalf - edgeMargin);

        // Raio máximo centrado em [0, 0, 0], limitado também pela extensão do Floor
        const configuredRadius = objectivesConfig.spawnRadius ?? template.spawnRadius ?? maxFloorRadius;
        const spawnRadius = Math.max(1.0, Math.min(configuredRadius, maxFloorRadius));

        // Obstáculos retangulares (AABB no plano XZ) para evitar spawn dentro de paredes, pilares ou cubo
        const obstacleBoxes = [];
        const pad = triggerRadius + 1.0;

        if (environmentConfig.centerCube) {
            const c = environmentConfig.centerCube;
            obstacleBoxes.push({
                x: c.initialPosition?.[0] ?? 0,
                z: c.initialPosition?.[2] ?? 0,
                halfW: (c.dimensions?.[0] ?? 1.5) / 2 + pad,
                halfD: (c.dimensions?.[2] ?? 1.5) / 2 + pad
            });
        }
        if (Array.isArray(environmentConfig.pillars)) {
            for (const p of environmentConfig.pillars) {
                const halfW = p.dimensions?.[0] !== undefined
                    ? p.dimensions[0] / 2
                    : (p.collider?.radius ?? p.radius ?? 0.5);
                const halfD = p.dimensions?.[2] !== undefined
                    ? p.dimensions[2] / 2
                    : (p.collider?.radius ?? p.radius ?? 0.5);
                obstacleBoxes.push({
                    x: p.position?.[0] ?? 0,
                    z: p.position?.[2] ?? 0,
                    halfW: halfW + pad,
                    halfD: halfD + pad
                });
            }
        }
        if (environmentConfig.maze && typeof World !== "undefined" && typeof World.buildMazeWalls === "function") {
            const mazeWalls = World.buildMazeWalls(environmentConfig.maze);
            for (const w of mazeWalls) {
                obstacleBoxes.push({
                    x: w.position[0],
                    z: w.position[2],
                    halfW: w.dimensions[0] / 2 + pad,
                    halfD: w.dimensions[2] / 2 + pad
                });
            }
        }

        const playerPos = this.config.player?.initialPosition ?? [0, 1.7, 8];
        const monsterPos = this.config.monster?.initialPosition ?? [0, 0, -12];
        const minCollectibleSpacing = Math.min(12.0, spawnRadius * 0.25);
        const baseY = template.initialPosition?.[1] ?? 1.5;

        const isPositionFree = (x, z) => {
            if (Math.hypot(x - playerPos[0], z - playerPos[2]) < 4.0) return false;
            if (Math.hypot(x - monsterPos[0], z - monsterPos[2]) < 3.0) return false;

            for (const box of obstacleBoxes) {
                if (Math.abs(x - box.x) < box.halfW && Math.abs(z - box.z) < box.halfD) {
                    return false;
                }
            }
            return true;
        };

        const isPositionValid = (x, z, placed) => {
            if (!isPositionFree(x, z)) return false;

            for (const item of placed) {
                if (Math.hypot(x - item.initialPosition[0], z - item.initialPosition[2]) < minCollectibleSpacing) {
                    return false;
                }
            }

            return true;
        };

        const generated = [];
        const maxAttempts = 300;

        for (let i = 0; i < requiredCount; i++) {
            const baseTemplate = objectivesConfig.collectibles?.[i] ?? template;
            let chosenX = 0;
            let chosenZ = 0;
            let found = false;

            for (let attempt = 0; attempt < maxAttempts; attempt++) {
                // Amostragem uniforme dentro do círculo de raio spawnRadius com origem em [0, 0, 0]
                const angle = Math.random() * Math.PI * 2;
                const r = Math.sqrt(Math.random()) * spawnRadius;
                const x = Math.cos(angle) * r;
                const z = Math.sin(angle) * r;
                if (isPositionValid(x, z, generated)) {
                    chosenX = x;
                    chosenZ = z;
                    found = true;
                    break;
                }
                if (isPositionFree(x, z)) {
                    chosenX = x;
                    chosenZ = z;
                }
            }

            // Fallback seguro caso a grade esteja muito densa
            if (!found && !isPositionFree(chosenX, chosenZ)) {
                chosenX = 0;
                chosenZ = 0;
            }

            generated.push({
                ...baseTemplate,
                id: i + 1,
                initialPosition: [chosenX, baseY, chosenZ]
            });
        }

        return {
            ...objectivesConfig,
            totalRequiredSlides: requiredCount,
            collectibles: generated
        };
    }

    /**
     * Pré-carrega texturas e modelos do GameConfig sem instanciar o Game.
     * Permite carregar os assets em background enquanto o jogador navega no menu inicial.
     */
    static async preloadAssets(config = new GameConfig()) {
        const canvas = document.getElementById(config.general.canvasId);
        if (!canvas) {
            console.error(`Canvas ${config.general.canvasId} não encontrado.`);
            return null;
        }

        // Ajustar resolução interna do canvas para alta nitidez
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;

        const [textures, models] = await Promise.all([
            this._loadTextures(config.assets.textures),
            this._loadModels(config.assets.models)
        ]);

        return { canvas, textures, models };
    }

    static async create(config = new GameConfig()) {
        const assets = await this.preloadAssets(config);
        if (!assets) return;

        return new Game(assets.canvas, assets.textures, assets.models, config);
    }

    static async _loadModels(modelsMap) {
        const entries = Object.entries(modelsMap);

        const loadedObjects = await Promise.all(
            entries.map(async ([name, src]) => {
                const objUrl = typeof src === "string" ? src : src?.obj;
                const mtlUrl = typeof src === "object" && src ? (src.mtl ?? null) : null;
                const obj = await ObjReader.loadOBJ(objUrl, mtlUrl);
                console.info(`Par de OBJ carregado: ${name}`, obj);
                return [name, obj];
            })
        );

        return Object.fromEntries(loadedObjects);
    }

    static async _loadTextures(texturesMap = {}) {
        const entries = Object.entries(texturesMap);

        const loadedTextures = await Promise.all(
            entries.map(async ([name, value]) => {
                if (value && typeof value === "object") {
                    const subTextures = await this._loadTextures(value);
                    return [name, subTextures];
                }
                const image = await this._loadImage(value);
                console.info(`Par de textura carregado: ${[name, image]}`);
                return [name, image];
            })
        );

        return Object.fromEntries(loadedTextures);
    }

    static _loadImage(src) {
        return new Promise((resolve, reject) => {
            const image = new Image();

            image.onload = () => resolve(image);
            image.onerror = () => reject(
                new Error(`Falha ao carregar imagem: ${src}`)
            );

            image.src = src;
        });
    }

    _setupEvents() {
        // Redimensionamento de janela
        window.addEventListener("resize", () => {
            this.canvas.width = window.innerWidth;
            this.canvas.height = window.innerHeight;
        });

        // Controles de teclado globais durante a partida
        window.addEventListener("keydown", (e) => {
            const key = e.key ? e.key.toLowerCase() : "";

            // Ctrl + Shift + X: Ativa/desativa o Modo Debug
            if (e.ctrlKey && e.shiftKey && key === 'x') {
                if (typeof e.preventDefault === "function") e.preventDefault();
                if (this.state === "PLAYING") {
                    this.toggleDebugMode();
                }
                return;
            }

            // Ctrl + K (somente com Modo Debug ativo): Ativa/desativa perseguição do monstro
            if (this.debugMode && e.ctrlKey && key === 'k') {
                if (typeof e.preventDefault === "function") e.preventDefault();
                if (this.state === "PLAYING") {
                    this.toggleMonsterChase();
                }
                return;
            }

            // Tecla F para ligar/desligar lanterna (fonte de luz móvel)
            if (this.state === "PLAYING" && !e.ctrlKey && key === 'f') {
                this.player.toggleFlashlight();
                this.updateFlashlightHUD();
            }

            // Tecla H para desabilitar/alternar a presença do HUD sobre a tela
            if (this.state === "PLAYING" && !e.ctrlKey && key === 'h') {
                this.toggleHUD();
            }

            // Tecla R para reiniciar se estiver em Game Over ou Vitória
            if ((this.state === "GAME_OVER" || this.state === "GAME_WON") && key === 'r') {
                location.reload();
            }
        });
    }

    /**
     * Inicia o jogo a partir da tela de título, exibindo o canvas e liberando o loop de gameplay.
     */
    playBackgroundMusic() {
        if (this.state !== "PLAYING" || !this.backgroundMusic.paused) return;
        this.backgroundMusic.play().catch(error => {
            if (error.name !== "NotAllowedError" && error.name !== "AbortError") {
                console.warn("Falha ao tocar a trilha", error);
            }
        });
    }

    startGameplay() {
        if (this.state !== "TITLE") return;

        const titleScreen = document.getElementById("title-screen");
        if (titleScreen) {
            titleScreen.hidden = true;
            titleScreen.style.display = "none";
        }

        const canvasContainer = document.getElementById("canvas-container");
        if (canvasContainer) {
            if (typeof canvasContainer.removeAttribute === "function") {
                canvasContainer.removeAttribute("hidden");
            }
            canvasContainer.hidden = false;
            canvasContainer.style.display = "block";
        }

        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;

        if (this.camera) {
            this.camera.keys = {};
            this.camera.mouseDeltaX = 0;
            this.camera.mouseDeltaY = 0;
        }

        this.lastTime = performance.now();
        this.state = "PLAYING";
        this.playBackgroundMusic();
        this.updateSlidesHUD();
        this.updateFlashlightHUD();

        // Tenta travar o ponteiro automaticamente ao clicar em Iniciar Jogo
        if (this.canvas && typeof this.canvas.requestPointerLock === "function") {
            try {
                const promise = this.canvas.requestPointerLock();
                if (promise && typeof promise.catch === "function") {
                    promise.catch(() => {});
                }
            } catch (_) {}
        }
    }

    /**
     * Ativa ou desativa o Modo Debug (FPS, voo livre com Space/Ctrl e Ctrl+K para perseguição).
     */
    toggleDebugMode() {
        this.debugMode = !this.debugMode;

        if (this.camera) {
            this.camera.flyEnabled = this.debugMode;
            if (!this.debugMode) {
                // Retorna o jogador à altura normal do chão ao sair do modo debug
                this.camera.position[1] = this.player ? this.player.eyeHeight : 1.7;
                if (this.player) this.player.syncCollider();
            }
        }

        if (!this.debugMode) {
            // Restaura perseguição normal ao sair do modo debug
            this.monsterChaseEnabled = true;
            if (this.world && this.world.monsterAI) {
                this.world.monsterAI.chaseEnabled = true;
            }
        }

        if (this.player && this.player.flashlight) {
            if (this.debugMode) {
                // Desativa consumo e garante bateria cheia durante o Modo Debug
                this.player.flashlightDepletionEnabled = false;
                this.player.flashlight.battery = 1.0;
                this.player.flashlight.cooldownRemaining = 0.0;
            } else {
                // Restaura consumo normal e níveis padrão da lanterna ao sair do Modo Debug
                this.player.flashlightDepletionEnabled = true;
                this.player.flashlight.battery = 1.0;
                this.player.flashlight.cooldownRemaining = 0.0;
            }
            this.updateFlashlightHUD();
        }

        this._fpsFrameCount = 0;
        this._fpsElapsedMs = 0;

        const fpsEl = document.getElementById("debug-fps");
        if (fpsEl) {
            fpsEl.style.display = this.debugMode ? "block" : "none";
            if (this.debugMode) {
                fpsEl.textContent = `FPS: ${this._currentFPS}`;
            }
        }

        console.info(`[DEBUG] Modo Debug ${this.debugMode ? "ATIVADO" : "DESATIVADO"}`);
    }

    /**
     * Ativa ou desativa a perseguição do monstro (Ctrl+K no Modo Debug).
     */
    toggleMonsterChase() {
        if (!this.debugMode) return;
        this.monsterChaseEnabled = !this.monsterChaseEnabled;
        if (this.world && this.world.monsterAI) {
            this.world.monsterAI.chaseEnabled = this.monsterChaseEnabled;
        }
        console.info(`[DEBUG] Perseguição do monstro: ${this.monsterChaseEnabled ? "ATIVADA" : "DESATIVADA"}`);
    }

    /**
     * Atualiza o contador de slides coletados no canto superior direito da HUD.
     */
    updateSlidesHUD() {
        const slidesCountEl = document.getElementById("hud-slides-count");
        if (slidesCountEl && this.player && this.world) {
            slidesCountEl.textContent = `${this.player.collectedCount} / ${this.world.collectiblesCount}`;
        }
    }

    /**
     * Atualiza o indicador de estado e a barra de bateria da lanterna no HUD.
     */
    updateFlashlightHUD() {
        if (!this.player || !this.player.flashlight) return;

        const fl = this.player.flashlight;
        const battery = Math.max(0.0, Math.min(1.0, fl.battery ?? 0.0));
        const percent = battery * 100;
        const roundedPercent = Math.round(percent);

        const hudFlashlight = document.getElementById("hud-flashlight");
        if (hudFlashlight) {
            hudFlashlight.textContent = fl.enabled ? "LIGADA" : "DESLIGADA";
            hudFlashlight.style.color = fl.enabled ? "#4caf50" : "#f44336";
        }

        const batteryFill = document.getElementById("flashlight-battery-fill");
        if (batteryFill) {
            batteryFill.style.width = `${percent.toFixed(1)}%`;
            if (battery > 0.5) {
                batteryFill.style.backgroundColor = "#4caf50";
            } else if (battery > 0.2) {
                batteryFill.style.backgroundColor = "#ff9800";
            } else {
                batteryFill.style.backgroundColor = "#f44336";
            }
        }

        const batteryText = document.getElementById("flashlight-battery-text");
        if (batteryText) {
            batteryText.textContent = `${roundedPercent}%`;
        }
    }

    /**
     * Desabilita ou reexibe os elementos do HUD sobre a tela.
     */
    toggleHUD() {
        this.hudVisible = !this.hudVisible;
        const displayValue = this.hudVisible ? "block" : "none";
        const hud = document.getElementById("hud");
        if (hud) {
            hud.style.display = displayValue;
        }
        const slidesCounter = document.getElementById("slides-counter");
        if (slidesCounter) {
            slidesCounter.style.display = displayValue;
        }
        const batteryPanel = document.getElementById("flashlight-battery-panel");
        if (batteryPanel) {
            batteryPanel.style.display = this.hudVisible ? "flex" : "none";
        }
    }

    start() {
        this.playBackgroundMusic();
        this.lastTime = performance.now();
        requestAnimationFrame((time) => this._loop(time));
    }

    _updateFPS(rawDeltaMs) {
        if (!this.debugMode) return;
        this._fpsFrameCount++;
        this._fpsElapsedMs += Math.max(0, rawDeltaMs);
        if (this._fpsElapsedMs >= 250) {
            this._currentFPS = Math.round((this._fpsFrameCount * 1000) / this._fpsElapsedMs);
            this._fpsFrameCount = 0;
            this._fpsElapsedMs = 0;
            const fpsEl = document.getElementById("debug-fps");
            if (fpsEl) {
                fpsEl.textContent = `FPS: ${this._currentFPS}`;
            }
        }
    }

    _loop(currentTime) {
        const rawDeltaMs = currentTime - this.lastTime;
        const deltaTime = Math.min(rawDeltaMs / 1000.0, 0.1);
        this.lastTime = currentTime;

        if (this.state === "TITLE") {
            requestAnimationFrame((time) => this._loop(time));
            return;
        }

        this._updateFPS(rawDeltaMs);

        // Se o player foi abatido, transiciona para GAME_OVER
        if (!this.player.alive && this.state !== "GAME_OVER" && this.state !== "GAME_WON") {
            this.gameOver();
        }

        if (this.state === "GAME_OVER" || this.state === "GAME_WON") {
            // Em estado de Game Over ou Vitória, o cenário não realiza animações, apenas renderiza como fundo
            this.render();
        } else {
            this.update(deltaTime);
            if (!this.player.alive && this.state !== "GAME_OVER" && this.state !== "GAME_WON") {
                this.gameOver();
            }
            this.render();
        }

        requestAnimationFrame((time) => this._loop(time));
    }

    update(deltaTime) {
        // Atualiza movimentação da câmera e jogador com resolução de colisão contra obstáculos
        const collisionManager = this.world ? this.world.collisionManager : null;
        const [previousX, , previousZ] = this.camera.position;
        this.camera.update(
            deltaTime,
            collisionManager,
            this.player ? this.player.collider : null,
            this.player ? this.player.eyeHeight : 1.7
        );
        if (this.player) {
            this.player.syncCollider();
            if (!this.camera.flyEnabled) {
                const [x, , z] = this.camera.position;
                this.player.updateFootsteps(Math.hypot(x - previousX, z - previousZ));
            }
            this.player.updateFlashlight(deltaTime);
            this.updateFlashlightHUD();
        }

        // Atualiza o mundo, animações, IA do monstro e gatilhos de colisão
        const aspect = this.canvas.width / this.canvas.height;

        this.world.update(deltaTime, this.player, this.camera, aspect);
        this.updateMonsterSpeech(deltaTime);
    }

    updateMonsterSpeech(deltaTime) {
        if (this.state !== "PLAYING" || !this.player.alive || !this.monsterSubtitle) return;
        this.monsterSubtitleTime = Math.max(0, this.monsterSubtitleTime - deltaTime);
        this.monsterSubtitle.hidden = this.monsterSubtitleTime === 0;
        this.monsterSpeechCooldown = Math.max(0, this.monsterSpeechCooldown - deltaTime);

        if (this.monsterSpeechCooldown > 0 || this.world.monster?.state !== "CHASING") return;

        this.monsterSpeechCooldown = 14;
        this.monsterSubtitleTime = 2.6;
        const term = this.monsterTerms[this.nextMonsterTermIndex];
        this.nextMonsterTermIndex = (this.nextMonsterTermIndex + 1) % this.monsterTerms.length;
        this.monsterSubtitle.textContent = `Professor Cientista: ${term}…`;
        this.monsterSubtitle.hidden = false;

        if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
        const speech = new window.SpeechSynthesisUtterance(`${term}…`);
        speech.lang = "pt-BR";
        speech.rate = 0.78;
        this.monsterUtterance = speech;
        speech.onend = speech.onerror = () => {
            if (this.monsterUtterance === speech) this.monsterUtterance = null;
        };
        window.speechSynthesis.speak(speech);
    }

    stopMonsterSpeech() {
        if (this.monsterSubtitle) this.monsterSubtitle.hidden = true;
        if (this.monsterUtterance) window.speechSynthesis.cancel();
        this.monsterUtterance = null;
    }

    render() {
        const aspect = this.canvas.width / this.canvas.height;
        Mat4.perspective(
            this.projectionMatrix,
            this.config.camera.fieldOfView,
            aspect,
            this.config.camera.near,
            this.config.camera.far
        );

        // Inicia frame configurando câmera, projeção e luz móvel
        this.renderer.beginFrame(this.camera, this.projectionMatrix, this.player);

        // Renderiza o cenário como fundo
        this.world.render(this.renderer);

        // Validação do estado do jogo
        switch (this.state) {
            case "GAME_OVER":
                this.renderGameOver();
                break;
            case "GAME_WON":
                this.renderWinScreen();
                break;
            case "PLAYING":
            default:
                break;
        }
    }

    winGame() {
        if (this.state !== "GAME_OVER") {
            this.state = "GAME_WON";
            this.stopMonsterSpeech();
            this.backgroundMusic.pause();
        }
    }

    gameOver() {
        if (this.state !== "PLAYING") return;
        this.state = "GAME_OVER";
        this.stopMonsterSpeech();
        this.backgroundMusic.pause();
        this.captureSound.currentTime = 0;
        this.captureSound.play().catch(error => console.warn("Falha ao tocar som de captura", error));
    }

    _hideGameplayOverlays() {
        const ids = ["hud", "top-right-hud", "slides-counter", "flashlight-battery-panel", "debug-fps", "crosshair", "click-prompt"];
        for (const id of ids) {
            const el = document.getElementById(id);
            if (el) el.style.display = "none";
        }
    }

    renderWinScreen() {
        if (!this.gameWinDisplayed) {
            this.gameWinDisplayed = true;

            // Libera o travamento do mouse
            if (document.exitPointerLock) {
                document.exitPointerLock();
            }

            // Oculta HUD, contadores, retículo e prompt de clique
            this._hideGameplayOverlays();

            // Exibe a tela de vitória que escurece gradualmente até o preto total
            const victoryScreen = document.getElementById("victory-screen");
            if (victoryScreen) {
                victoryScreen.classList.remove("victory-hidden");
                victoryScreen.classList.add("victory-visible");
                victoryScreen.style.display = "flex";
                victoryScreen.style.visibility = "visible";
                void victoryScreen.offsetWidth; // Força reflow para transição suave de opacidade
                victoryScreen.style.opacity = "1";

                // Chamada do jingle de vitória e validação para não tocar repetidamente
                if (!this.jinglePlayed && this.winJingle) {
                    this.winJingle.play().then(r => r);
                    this.jinglePlayed = true;
                }

                // Dispara a animação de confetti nos dois cantos inferiores da tela
                const fireA = document.getElementById("cn-fire-a");
                const fireB = document.getElementById("cn-fire-b");
                if (fireA && fireB) {
                    setTimeout(() => {
                        if (!fireA.checked) {
                            fireA.checked = true;
                        } else {
                            fireB.checked = true;
                        }
                    }, 600);
                }
            }
        }
    }

    renderGameOver() {
        if (!this.gameOverDisplayed) {
            this.gameOverDisplayed = true;

            // Libera o travamento do mouse
            if (document.exitPointerLock) {
                document.exitPointerLock();
            }

            // Oculta HUD, contadores e retículo
            this._hideGameplayOverlays();

            // Exibe a tela de Game Over suavemente
            const gameOverScreen = document.getElementById("game-over-screen");
            if (gameOverScreen) {
                gameOverScreen.classList.remove("game-over-hidden");
                gameOverScreen.classList.add("game-over-visible");
                gameOverScreen.style.display = "flex";
                gameOverScreen.style.visibility = "visible";
                void gameOverScreen.offsetWidth; // Força reflow para transição suave de opacidade
                gameOverScreen.style.opacity = "1";
            }
        }
    }
}

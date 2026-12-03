/**
 * Entidades do Jogo: Jogador, Monstro e Coletáveis (Slides/Páginas)
 */

class Player {
    constructor(camera, playerConfig = {}, flashlightConfig = {}) {
        this.alive = true;
        this.camera = camera;
        this.collectedCount = 0;
        this.footstep = new Audio("src/assets/sound/passo.wav");
        this.footstep.volume = 0.32;
        this.distanceToNextStep = 0.25;
        this.leftStep = true;
        this.totalSlides = playerConfig.totalSlides ?? 8;

        // Configurações do colisor em cápsula
        const colConf = playerConfig.collider ?? {};
        this.radius = colConf.radius ?? 0.4;
        this.height = colConf.height ?? 1.8;
        this.eyeHeight = colConf.eyeHeight ?? 1.7;

        this.collider = new CapsuleCollider(this.radius, this.height, [0, 0, 0], {
            parentEntity: this,
            blocksMovement: true,
            blocksVision: false
        });
        this.collider.syncWithEye(this.camera.position, this.eyeHeight);

        // Variavel para modo Debug
        this.flashlightDepletionEnabled = true;

        // Lanterna (Fonte de luz móvel que acompanha o jogador)
        this.flashlight = {
            enabled: flashlightConfig.enabled ?? true,
            battery: playerConfig.flashlightBattery ?? 1.0,
            depletionRate: flashlightConfig.depletionRate ?? playerConfig.depletionRate ?? 0.05,
            replenishRate: flashlightConfig.replenishRate ?? playerConfig.replenishRate ?? 0.015,
            depletionCooldown: flashlightConfig.depletionCooldown ?? playerConfig.depletionCooldown ?? 2.0,
            cooldownRemaining: 0.0,
            onSoundEffect: playerConfig.onSoundEffect,
            offSoundEffect: playerConfig.offSoundEffect,
            failSoundEffect: playerConfig.failSoundEffect,
            color: flashlightConfig.color ?? [1.0, 0.95, 0.8], // Luz quente de lanterna
            intensity: flashlightConfig.intensity ?? 1.2
        };
    }

    updateFootsteps(distance) {
        if (distance <= 0.0001) return;
        this.distanceToNextStep -= distance;
        if (this.distanceToNextStep > 0) return;

        this.distanceToNextStep += 2.1;
        this.footstep.playbackRate = this.leftStep ? 0.95 : 1.05;
        this.leftStep = !this.leftStep;
        this.footstep.currentTime = 0;
        this.footstep.play().catch(() => {}); // O navegador pode bloquear áudio sem interação.
    }

    toggleFlashlight() {
        if (this.flashlight.battery > 0.0 || !this.flashlightDepletionEnabled) {
            this.flashlight.enabled = !this.flashlight.enabled;

            const click = this.flashlight.enabled ? this.flashlight.onSoundEffect : this.flashlight.offSoundEffect;
            if (click) {
                click.currentTime = 0;
                click.play().catch(error => console.warn("Falha ao tocar clique da lanterna", error));
            }
        } else {
            this.flashlight.enabled = false;
            if (this.flashlight.failSoundEffect && typeof this.flashlight.failSoundEffect.play === "function") {
                this.flashlight.failSoundEffect.play().then(r => r);
            }
        }
    }

    /**
     * Atualiza a carga da bateria da lanterna (depletionRate ao usar, replenishRate ao desligar).
     * @param {number} deltaTime - Tempo decorrido em segundos.
     */
    updateFlashlight(deltaTime) {
        if (!this.flashlight || deltaTime <= 0) return;

        if (!this.flashlightDepletionEnabled) return;

        if (this.flashlight.enabled) {
            this.flashlight.battery = Math.max(
                0.0,
                this.flashlight.battery - this.flashlight.depletionRate * deltaTime
            );

            if (this.flashlight.battery <= 0.0) {
                this.flashlight.battery = 0.0;
                this.flashlight.enabled = false;
                this.flashlight.cooldownRemaining = this.flashlight.depletionCooldown;
                if (this.flashlight.offSoundEffect && typeof this.flashlight.offSoundEffect.play === "function") {
                    this.flashlight.offSoundEffect.play().then(r => r);
                }
            }
        } else {
            if (this.flashlight.cooldownRemaining > 0.0) {
                this.flashlight.cooldownRemaining = Math.max(0.0, this.flashlight.cooldownRemaining - deltaTime);
                return;
            }
            this.flashlight.battery = Math.min(
                1.0,
                this.flashlight.battery + this.flashlight.replenishRate * deltaTime
            );
        }
    }

    /**
     * Sincroniza o colisor com a posição atual da câmera
     */
    syncCollider() {
        this.collider.syncWithEye(this.camera.position, this.eyeHeight);
    }

    /**
     * Mata o jogador
     * */
    kill() {
        this.alive = false;
    }
}

class Monster {
    constructor(model, monsterConfig = {}) {
        this.model = model; // ModelObject (geometria + modelMatrix)

        // Posição do monstro no mundo (fonte de verdade)
        this.position = Vec3.create(
            ...(monsterConfig.initialPosition ?? [0, 0, -12])
        );

        // Velocidades
        this.speed = monsterConfig.speed ?? 2.8;
        this.chaseSpeed = monsterConfig.chaseSpeed ?? 4.8;
        this.stopDistance = monsterConfig.stopDistance ?? 1.8;
        this.detectionDistance = monsterConfig.detectionDistance ?? 35.0;
        this.unfreezeDelay = monsterConfig.unfreezeDelay ?? 0.35;

        // Estado da máquina de estados finita (FSM)
        this.state = "IDLE"; // IDLE | CHASING | OBSERVED | REPOSITIONING | ATTACKING
        this.isObserved = false;
        this.timeSinceUnobserved = 0;

        // Dimensões dinâmicas baseadas no collider e na escala do modelo OBJ (origem na base Y=0)
        const colConf = monsterConfig.collider ?? {};
        const scale = monsterConfig.scale ?? [1, 1, 1];
        const scaleXZ = Math.max(Math.abs(scale[0] ?? 1), Math.abs(scale[2] ?? 1));
        const scaleY = Math.abs(scale[1] ?? 1);

        this.height = (colConf.height ?? 2.85) * scaleY;
        this.radius = (colConf.radius ?? 0.5) * scaleXZ;

        // Parâmetros de visibilidade (15% inferior, 50% tronco, 85% cabeça)
        const visConf = monsterConfig.visibility ?? {};
        this.visibilityRatios = Array.isArray(visConf.sampleRatios) && visConf.sampleRatios.length > 0
            ? [...visConf.sampleRatios]
            : [0.15, 0.50, 0.85];
        this.frustumMargin = visConf.frustumMargin ?? Math.max(this.radius, 0.6);

        // Parâmetros e estado de teletransporte controlado
        const tpConf = monsterConfig.teleport ?? {};
        this.teleport = {
            enabled: tpConf.enabled ?? true,
            chaseRange: tpConf.chaseRange ?? 20.0,
            outOfRangeDuration: tpConf.outOfRangeDuration ?? 5.0,
            minDistance: tpConf.minDistance ?? 6.0,
            maxDistance: tpConf.maxDistance ?? 12.0,
            cooldown: tpConf.cooldown ?? 10.0,
            requireOcclusion: tpConf.requireOcclusion ?? false,
            subdivisionsPerCell: tpConf.subdivisionsPerCell ?? 2,
            debugLog: tpConf.debugLog ?? false
        };
        this.outOfRangeTimer = 0.0;
        this.teleportCooldown = 0.0;

        // Colisor em cápsula do monstro
        this.collider = new CapsuleCollider(this.radius, this.height, this.position, {
            parentEntity: this,
            blocksMovement: true,
            blocksVision: true
        });

        // Sincroniza a posição do ModelObject e do Collider
        this._syncModel();
    }

    /**
     * Calcula dinamicamente os pontos de verificação de visibilidade
     * (parte inferior 15%, centro do tronco 50%, cabeça 85%) a partir de uma posição base.
     *
     * @param {Float32Array|number[]} [basePosition=this.position]
     * @returns {number[][]}
     */
    getVisibilitySamplePoints(basePosition = this.position) {
        const x = basePosition[0];
        const y = basePosition[1];
        const z = basePosition[2];
        return this.visibilityRatios.map(ratio => [x, y + this.height * ratio, z]);
    }

    /**
     * Reposiciona o monstro atomicamente, atualizando posição, orientação,
     * matriz de transformação do ModelObject e CapsuleCollider.
     *
     * @param {Float32Array|number[]} newPosition
     * @param {Float32Array|number[]|null} [targetPosition=null]
     */
    teleportTo(newPosition, targetPosition = null) {
        Vec3.set(this.position, newPosition[0], newPosition[1] ?? 0, newPosition[2]);
        if (targetPosition && this.model) {
            this.faceTarget(targetPosition);
        }
        this._syncModel();
    }

    /** Sincroniza posição e rotação do Monster -> ModelObject e Collider */
    _syncModel() {
        if (this.model) {
            Vec3.set(this.model.position, this.position[0], this.position[1], this.position[2]);
            this.model.updateModelMatrix();
        }
        if (this.collider) {
            this.collider.syncWithBase(this.position);
        }
    }

    /** Rotaciona o modelo para encarar uma posição alvo (plano XZ) */
    faceTarget(targetPosition) {
        const dx = targetPosition[0] - this.position[0];
        const dz = targetPosition[2] - this.position[2];
        this.model.rotationY = Math.atan2(dx, dz);
    }
}

class Collectible {
    /**
     * @param {GeometryObject} geometry - Objeto visual renderizável (ex: Rectangle2D)
     * @param {object} config - Configurações do item
     */
    constructor(geometry, config = {}) {
        this.geometry = geometry;
        this.id = config.id ?? 1;
        this.soundEffect = config.soundEffect ?? undefined;
        this.collected = false;

        const triggerRadius = config.triggerRadius ?? 0.8;
        this.collider = new SphereCollider(geometry.position, triggerRadius, {
            isTrigger: true,
            blocksMovement: false,
            blocksVision: false,
            parentEntity: this
        });
    }

    /**
     * Marca o item como coletado
     */
    collect() {
        if (this.collected) return;
        this.collected = true;
        if (this.soundEffect !== undefined) {
            this.soundEffect.currentTime = 0;
            this.soundEffect.play().catch(error => console.warn("Falha ao tocar som de coleta", error));
        } else {
            console.error(`Erro ao tocar efeito sonoro de coletável: soundEffect = ${this.soundEffect}`)
        }
    }

    /**
     * Atualiza a posição do trigger se o objeto flutuar/animar
     */
    syncCollider() {
        if (this.geometry && this.collider) {
            this.collider.setPosition(this.geometry.position);
        }
    }
}

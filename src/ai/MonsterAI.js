/**
 * MonsterAI — Inteligência Artificial do Monstro (Weeping Angel)
 *
 * Responsabilidades:
 * 1. Detecção de observação multiponto (15%, 50%, 85% da altura) via Frustum conservador + Raycasting (LoS).
 * 2. Máquina de estados finita (FSM): IDLE → CHASING ↔ OBSERVED ↔ REPOSITIONING → ATTACKING.
 * 3. Perseguição direta (Seek Steering) no plano XZ com resolução de colisão.
 * 4. Teletransporte controlado por distância/tempo fora do alcance e cooldown independente.
 */

class MonsterAI {
    constructor() {
        // Estado booleano que permite desativar a perseguição (Ctrl+K no Modo Debug)
        this.chaseEnabled = true;

        // Reutilizáveis para evitar alocações por frame
        this._direction = Vec3.create();
        this._samplePoint = Vec3.create();
        this._testCapsule = new CapsuleCollider(0.5, 2.85, [0, 0, 0]);

        // Telemetria de depuração (Etapa 5)
        this.lastVisiblePointsCount = 0;
        this.lastValidDestinationsCount = 0;
        this.debugInfo = {
            distanceToPlayer: 0,
            outOfRangeTimer: 0,
            teleportCooldown: 0,
            visiblePoints: 0,
            validDestinations: 0,
            state: "IDLE"
        };
    }

    // ─────────────────────────────────────────────────
    //  1. Detecção de observação — Frustum Check + LoS
    // ─────────────────────────────────────────────────

    /**
     * Verifica se um ponto 3D está dentro do frustum da câmera,
     * com suporte a margem conservadora para evitar movimento perceptível nas bordas do FOV.
     *
     * @param {FPSCamera} camera  - Câmera FPS do jogador.
     * @param {Float32Array|number[]} point - Posição 3D a verificar.
     * @param {number} aspectRatio - Largura / Altura do canvas.
     * @param {number} [margin=0] - Margem conservadora em unidades do mundo (ex: raio do monstro).
     * @returns {boolean}
     */
    isInsideFrustum(camera, point, aspectRatio, margin = 0) {
        const dx = point[0] - camera.position[0];
        const dy = point[1] - camera.position[1];
        const dz = point[2] - camera.position[2];

        // Profundidade ao longo do eixo forward
        const depth = dx * camera.forward[0] + dy * camera.forward[1] + dz * camera.forward[2];

        // Fora do intervalo [near, far]? (Com margem conservadora em near/far)
        if (depth < camera.near - margin || depth > camera.far + margin) {
            return false;
        }

        const effectiveDepth = Math.max(depth, camera.near);

        // Projeção horizontal (eixo right) e vertical (eixo up)
        const horizontal = Math.abs(dx * camera.right[0] + dy * camera.right[1] + dz * camera.right[2]);
        const vertical   = Math.abs(dx * camera.up[0]    + dy * camera.up[1]    + dz * camera.up[2]);

        // FOV em radianos (camera.fieldOfView está em graus)
        const halfFovY = (camera.fieldOfView * Math.PI / 180.0) / 2.0;
        const halfFovX = Math.atan(Math.tan(halfFovY) * aspectRatio);

        const maxHorizontal = effectiveDepth * Math.tan(halfFovX) + margin;
        const maxVertical   = effectiveDepth * Math.tan(halfFovY) + margin;

        return horizontal <= maxHorizontal && vertical <= maxVertical;
    }

    /**
     * Testa se existe linha de visão limpa (sem obstáculos com blocksVision) entre a câmera e um ponto 3D.
     *
     * @param {FPSCamera} camera
     * @param {Float32Array|number[]} point
     * @param {CollisionManager|null} collisionManager
     * @param {Collider|null} [ignoreCollider=null]
     * @returns {boolean} true se a linha de visão está desobstruída
     */
    hasLineOfSight(camera, point, collisionManager = null, ignoreCollider = null) {
        if (!collisionManager) return true;

        const dx = point[0] - camera.position[0];
        const dy = point[1] - camera.position[1];
        const dz = point[2] - camera.position[2];
        const distToPoint = Math.hypot(dx, dy, dz);

        if (distToPoint <= 1e-4) return true;

        const ray = new Ray(camera.position, [dx, dy, dz]);
        const hit = collisionManager.raycast(
            ray,
            Math.max(0, distToPoint - 0.1),
            c => c.blocksVision && c !== ignoreCollider
        );

        return !hit.hit;
    }

    /**
     * Conta quantos pontos amostrais (15%, 50%, 85% da altura) em uma posição base
     * estão visíveis pelo jogador (dentro do frustum e com linha de visão livre).
     *
     * @param {Float32Array|number[]} basePosition
     * @param {Monster} monster
     * @param {FPSCamera} camera
     * @param {number} aspectRatio
     * @param {CollisionManager|null} [collisionManager=null]
     * @param {number|null} [margin=null]
     * @returns {number}
     */
    countVisiblePointsAt(basePosition, monster, camera, aspectRatio, collisionManager = null, margin = null) {
        const effectiveMargin = margin ?? monster.frustumMargin ?? monster.radius ?? 0.6;
        const samplePoints = typeof monster.getVisibilitySamplePoints === "function"
            ? monster.getVisibilitySamplePoints(basePosition)
            : [
                [basePosition[0], basePosition[1] + monster.height * 0.15, basePosition[2]],
                [basePosition[0], basePosition[1] + monster.height * 0.50, basePosition[2]],
                [basePosition[0], basePosition[1] + monster.height * 0.85, basePosition[2]]
            ];

        let visibleCount = 0;
        for (let i = 0; i < samplePoints.length; i++) {
            const pt = samplePoints[i];
            Vec3.set(this._samplePoint, pt[0], pt[1], pt[2]);

            // 1. Verifica frustum primeiro para evitar Ray Casting desnecessário
            if (!this.isInsideFrustum(camera, this._samplePoint, aspectRatio, effectiveMargin)) {
                continue;
            }

            // 2. Ray Casting para validar oclusão por paredes/pilares
            if (this.hasLineOfSight(camera, this._samplePoint, collisionManager, monster.collider)) {
                visibleCount++;
            }
        }

        return visibleCount;
    }

    /**
     * Verifica se o monstro está sendo observado pelo jogador,
     * testando os 3 pontos dinâmicos (15% inferior, 50% tronco, 85% cabeça).
     * Considera observado se pelo menos 1 ponto estiver visível.
     *
     * @param {Monster} monster
     * @param {FPSCamera} camera
     * @param {number} aspectRatio
     * @param {CollisionManager} [collisionManager=null]
     * @returns {boolean}
     */
    isMonsterObserved(monster, camera, aspectRatio, collisionManager = null) {
        const visibleCount = this.countVisiblePointsAt(
            monster.position,
            monster,
            camera,
            aspectRatio,
            collisionManager
        );
        this.lastVisiblePointsCount = visibleCount;
        return visibleCount > 0;
    }

    // ─────────────────────────────────────────────────
    //  2. Seek Steering — Perseguição direta no plano XZ
    // ─────────────────────────────────────────────────

    /**
     * Move o monstro em direção ao jogador no plano XZ com suporte a resolução de colisão.
     *
     * @param {Monster} monster
     * @param {Player} player
     * @param {number} deltaTime
     * @param {CollisionManager} [collisionManager=null]
     */
    /** Verifica se o jogador está dentro do alcance vertical do monstro (evita morte durante voo no Modo Debug). */
    _isWithinVerticalReach(monster, player) {
        const playerFeetY = player.camera.position[1] - (player.eyeHeight ?? 1.7);
        const monsterTopY = monster.position[1] + (monster.height ?? 2.85);
        return playerFeetY <= monsterTopY + 0.5;
    }

    seek(monster, player, deltaTime, collisionManager = null) {
        if (!this.chaseEnabled) return;

        const targetPos = player.camera.position;

        const dx = targetPos[0] - monster.position[0];
        const dz = targetPos[2] - monster.position[2];
        const distance = Math.hypot(dx, dz);

        const playerRadius = player.radius ?? 0.4;
        const monsterRadius = monster.radius ?? 0.5;
        const contactDistance = playerRadius + monsterRadius + 0.35;
        const attackDistance = Math.max(contactDistance, monster.stopDistance ?? 1.5);

        if (distance <= attackDistance && this._isWithinVerticalReach(monster, player)) {
            monster.state = "ATTACKING";
            player.kill();
            return;
        }

        if (distance < 1e-4) {
            return;
        }

        // Velocidade progressiva: mais rápido quando próximo
        const speed = distance > 10.0 ? monster.speed : monster.chaseSpeed;

        const dirX = dx / distance;
        const dirZ = dz / distance;
        const movement = [dirX * speed * deltaTime, 0, dirZ * speed * deltaTime];

        if (collisionManager && monster.collider) {
            const resolved = collisionManager.resolveMovement(
                monster.collider,
                monster.position,
                movement,
                false, // isEyePosition = false
                0,
                c => c.blocksMovement && !c.isTrigger && c !== player.collider
            );
            monster.position[0] = resolved[0];
            monster.position[1] = resolved[1];
            monster.position[2] = resolved[2];
        } else {
            monster.position[0] += movement[0];
            monster.position[2] += movement[2];
        }

        // Rotaciona o modelo para encarar o jogador
        monster.faceTarget(targetPos);

        // Sincroniza o ModelObject com a nova posição
        monster._syncModel();
    }

    // ─────────────────────────────────────────────────
    //  3. Teletransporte Controlado (Distância, Cooldown e Destino)
    // ─────────────────────────────────────────────────

    /**
     * Atualiza os temporizadores independentes de teletransporte usando deltaTime.
     * - Cooldown reduz continuamente até 0.
     * - outOfRangeTimer incrementa enquanto o jogador estiver além de chaseRange (mesmo observado)
     *   e reinicia imediatamente se o jogador retornar ao alcance.
     *
     * @param {number} deltaTime
     * @param {Monster} monster
     * @param {number} distanceToPlayer
     */
    updateTeleportTimers(deltaTime, monster, distanceToPlayer) {
        if (!monster.teleport || deltaTime <= 0) return;

        // Cooldown independente entre teletransportes
        if (monster.teleportCooldown > 0) {
            monster.teleportCooldown = Math.max(0.0, monster.teleportCooldown - deltaTime);
        }

        const chaseRange = monster.teleport.chaseRange ?? 20.0;
        if (distanceToPlayer > chaseRange) {
            monster.outOfRangeTimer += deltaTime;
        } else {
            monster.outOfRangeTimer = 0.0;
        }
    }

    /**
     * Avalia se uma posição navegável candidata atende a todos os critérios de teletransporte:
     * - Dentro do intervalo [minDistance, maxDistance] do jogador
     * - Distante da posição atual do monstro
     * - Livre de colisões considerando o volume completo do CapsuleCollider do monstro
     * - Fora do frustum da câmera (com margem conservadora) em todos os 3 pontos de altura
     * - Verificação de oclusão por Ray Casting (padrão híbrido: prioriza ocluídos; se requireOcclusion=true, exige oclusão)
     *
     * @returns {{ valid: boolean, occluded: boolean, distanceToPlayer: number }}
     */
    evaluateTeleportDestination(candidatePos, monster, player, camera, aspectRatio, collisionManager) {
        const invalid = { valid: false, occluded: false, distanceToPlayer: Infinity };
        const tp = monster.teleport;
        if (!tp) return invalid;

        const cx = candidatePos[0];
        const cy = candidatePos[1] ?? 0;
        const cz = candidatePos[2];

        // 1. Distância ao jogador dentro de [minDistance, maxDistance]
        const distToPlayer = Math.hypot(cx - camera.position[0], cz - camera.position[2]);
        if (distToPlayer < tp.minDistance || distToPlayer > tp.maxDistance) {
            return invalid;
        }

        // 2. Evitar selecionar a própria posição atual do monstro
        const distToCurrent = Math.hypot(cx - monster.position[0], cz - monster.position[2]);
        if (distToCurrent < 2.0) {
            return invalid;
        }

        // 3. Verificar se o volume do CapsuleCollider do monstro está livre de paredes/obstáculos/jogador
        if (collisionManager) {
            this._testCapsule.radius = monster.radius;
            this._testCapsule.height = Math.max(monster.height, monster.radius * 2.0);
            this._testCapsule.syncWithBase([cx, cy, cz]);

            const hits = collisionManager.checkCollision(
                this._testCapsule,
                c => c.blocksMovement && !c.isTrigger && c !== monster.collider
            );
            if (hits.length > 0) {
                return invalid;
            }
        }

        // 4. Garantir que nenhum dos 3 pontos no destino esteja no campo de visão (frustum)
        //    e checar oclusão via Ray Casting contra paredes/pilares
        const destMargin = (monster.frustumMargin ?? monster.radius ?? 0.6) + 0.4;
        const samplePoints = typeof monster.getVisibilitySamplePoints === "function"
            ? monster.getVisibilitySamplePoints([cx, cy, cz])
            : [
                [cx, cy + monster.height * 0.15, cz],
                [cx, cy + monster.height * 0.50, cz],
                [cx, cy + monster.height * 0.85, cz]
            ];

        let anyPointHasClearLoS = false;
        for (let i = 0; i < samplePoints.length; i++) {
            const pt = samplePoints[i];
            if (this.isInsideFrustum(camera, pt, aspectRatio, destMargin)) {
                return invalid; // Dentro do campo de visão do jogador -> rejeitar sempre!
            }
            if (this.hasLineOfSight(camera, pt, collisionManager, monster.collider)) {
                anyPointHasClearLoS = true;
            }
        }

        const fullyOccluded = !anyPointHasClearLoS;

        // Modo estrito opcional: rejeita destinos sem parede bloqueando o raio
        if (tp.requireOcclusion && !fullyOccluded) {
            return invalid;
        }

        return { valid: true, occluded: fullyOccluded, distanceToPlayer: distToPlayer };
    }

    /**
     * Seleciona um destino navegável válido para teletransporte, priorizando destinos
     * ocluídos por obstáculos e próximos da distância média entre minDistance e maxDistance.
     *
     * @returns {number[]|null}
     */
    findTeleportDestination(monster, player, camera, aspectRatio, collisionManager, navigablePositions) {
        if (!Array.isArray(navigablePositions) || navigablePositions.length === 0) {
            this.lastValidDestinationsCount = 0;
            return null;
        }

        const tp = monster.teleport;
        const idealDistance = (tp.minDistance + tp.maxDistance) / 2.0;
        const validCandidates = [];

        for (let i = 0; i < navigablePositions.length; i++) {
            const pos = navigablePositions[i];
            const evalResult = this.evaluateTeleportDestination(
                pos,
                monster,
                player,
                camera,
                aspectRatio,
                collisionManager
            );
            if (evalResult.valid) {
                validCandidates.push({
                    position: pos,
                    occluded: evalResult.occluded,
                    score: Math.abs(evalResult.distanceToPlayer - idealDistance)
                });
            }
        }

        this.lastValidDestinationsCount = validCandidates.length;
        if (validCandidates.length === 0) {
            return null;
        }

        // Padrão híbrido: se existirem destinos totalmente ocluídos por paredes/pilares, prioriza-os
        const occludedPool = validCandidates.filter(c => c.occluded);
        const pool = occludedPool.length > 0 ? occludedPool : validCandidates;

        // Ordena pela proximidade à distância ideal (evitando extremos muito perto ou muito longe)
        pool.sort((a, b) => a.score - b.score);

        // Escolhe aleatoriamente entre os top 3 melhores para evitar previsibilidade rígida
        const topK = Math.min(3, pool.length);
        const chosen = pool[Math.floor(Math.random() * topK)];
        return chosen.position;
    }

    /**
     * Tenta executar o teletransporte controlado do monstro para uma posição navegável segura.
     *
     * @returns {boolean} true se o teletransporte foi executado
     */
    tryTeleport(monster, player, camera, aspectRatio, collisionManager, navigablePositions) {
        const tp = monster.teleport;
        if (!tp || !tp.enabled || !this.chaseEnabled) return false;
        if (monster.isObserved) return false;
        if (monster.outOfRangeTimer < tp.outOfRangeDuration) return false;
        if (monster.teleportCooldown > 0) return false;

        monster.state = "REPOSITIONING";
        const destination = this.findTeleportDestination(
            monster,
            player,
            camera,
            aspectRatio,
            collisionManager,
            navigablePositions
        );

        if (!destination) {
            return false;
        }

        // Reposiciona de forma consistente: posição, rotação, modelMatrix e CapsuleCollider
        monster.teleportTo(destination, camera.position);
        monster.outOfRangeTimer = 0.0;
        monster.teleportCooldown = tp.cooldown;
        monster.state = "CHASING";

        if (tp.debugLog) {
            console.info(
                `[MONSTER TELEPORT] Reposicionado para [${destination[0].toFixed(1)}, ${destination[1].toFixed(1)}, ${destination[2].toFixed(1)}] ` +
                `(destinos válidos: ${this.lastValidDestinationsCount}, cooldown: ${tp.cooldown}s)`
            );
        }

        return true;
    }

    /** Atualiza snapshot de telemetria de depuração da IA */
    _recordDebugInfo(monster, distanceToPlayer) {
        this.debugInfo.distanceToPlayer = distanceToPlayer;
        this.debugInfo.outOfRangeTimer = monster.outOfRangeTimer ?? 0;
        this.debugInfo.teleportCooldown = monster.teleportCooldown ?? 0;
        this.debugInfo.visiblePoints = this.lastVisiblePointsCount;
        this.debugInfo.validDestinations = this.lastValidDestinationsCount;
        this.debugInfo.state = monster.state;
    }

    // ─────────────────────────────────────────────────
    //  4. FSM — Máquina de Estados
    // ─────────────────────────────────────────────────

    /**
     * Atualiza a IA do monstro a cada frame.
     *
     * @param {number} deltaTime
     * @param {Monster} monster
     * @param {Player} player
     * @param {FPSCamera} camera
     * @param {number} aspectRatio
     * @param {CollisionManager} [collisionManager=null]
     * @param {number[][]} [navigablePositions=[]]
     */
    update(deltaTime, monster, player, camera, aspectRatio, collisionManager = null, navigablePositions = []) {
        if (!player || !player.alive) return;

        // 1. Distância ao jogador no plano XZ
        const dx = camera.position[0] - monster.position[0];
        const dz = camera.position[2] - monster.position[2];
        const distanceToPlayer = Math.hypot(dx, dz);

        // 2. Atualizar temporizadores independentes de teletransporte (outOfRangeTimer e cooldown)
        this.updateTeleportTimers(deltaTime, monster, distanceToPlayer);

        // 3. Verificação de Ataque / Colisão Letal Imediata
        // Respeita alcance vertical para permitir que o Dev sobrevoe o mapa no Modo Debug sem morrer
        const withinVerticalReach = this._isWithinVerticalReach(monster, player);

        const playerRadius = player.radius ?? 0.4;
        const monsterRadius = monster.radius ?? 0.5;
        const contactDistance = playerRadius + monsterRadius + 0.35; // ~1.25m
        const attackDistance = Math.max(contactDistance, monster.stopDistance ?? 1.5);

        const isColliding = withinVerticalReach && (
            (player.collider && monster.collider && player.collider.intersects(monster.collider)) ||
            (distanceToPlayer <= attackDistance)
        );

        if (isColliding || monster.state === "ATTACKING") {
            monster.state = "ATTACKING";
            this._recordDebugInfo(monster, distanceToPlayer);
            player.kill();
            console.warn(`[MONSTER AI] GAME OVER! O monstro te pegou a ${distanceToPlayer.toFixed(2)}m!`);
            return;
        }

        // 4. Verificar observação multiponto (Frustum conservador + Ray Casting em 15%, 50%, 85%)
        const observed = this.isMonsterObserved(monster, camera, aspectRatio, collisionManager);
        monster.isObserved = observed;

        // 5. Se observado → congelar completamente (bloqueia movimento E teletransporte)
        if (observed) {
            monster.state = "OBSERVED";
            monster.timeSinceUnobserved = 0;
            this._recordDebugInfo(monster, distanceToPlayer);
            return;
        }

        // 6. Não está sendo observado: verificar oportunidade de teletransporte
        if (
            monster.teleport &&
            monster.teleport.enabled &&
            this.chaseEnabled &&
            monster.outOfRangeTimer >= monster.teleport.outOfRangeDuration &&
            monster.teleportCooldown <= 0
        ) {
            const teleported = this.tryTeleport(
                monster,
                player,
                camera,
                aspectRatio,
                collisionManager,
                navigablePositions
            );
            if (teleported) {
                this._recordDebugInfo(
                    monster,
                    Math.hypot(camera.position[0] - monster.position[0], camera.position[2] - monster.position[2])
                );
                return;
            }
            // Nenhum destino válido encontrado -> retorna ao estado adequado sem mover
            monster.state = distanceToPlayer <= monster.detectionDistance ? "CHASING" : "IDLE";
        }

        // 7. Transições normais da FSM (mantendo detectionDistance = 35.0)
        switch (monster.state) {
            case "IDLE":
                if (distanceToPlayer <= monster.detectionDistance) {
                    monster.state = "CHASING";
                }
                break;

            case "OBSERVED":
                // Acabou de deixar de ser observado — atraso antes de reiniciar perseguição
                monster.timeSinceUnobserved += deltaTime;
                if (monster.timeSinceUnobserved >= monster.unfreezeDelay) {
                    monster.state = distanceToPlayer <= monster.detectionDistance ? "CHASING" : "IDLE";
                }
                break;

            case "CHASING":
                if (distanceToPlayer <= monster.detectionDistance) {
                    if (this.chaseEnabled) {
                        this.seek(monster, player, deltaTime, collisionManager);
                    }
                } else {
                    monster.state = "IDLE";
                }
                break;

            case "REPOSITIONING":
                monster.state = distanceToPlayer <= monster.detectionDistance ? "CHASING" : "IDLE";
                break;
        }

        this._recordDebugInfo(monster, distanceToPlayer);
    }
}

/**
 * World (GameWorld)
 * Responsável por instanciar as entidades do cenário, gerenciar seus
 * buffers de renderização, colisores de física, atualizar animações e desenhar o mundo.
 */

class World {
    constructor(renderer, game, models = {}, environmentConfig = {}, objectivesConfig = {}, monsterConfig = {}) {
        // Suporte flexível caso os argumentos sejam invertidos (game, renderer)
        if (renderer && typeof renderer.createMeshBuffers !== "function" && game && typeof game.createMeshBuffers === "function") {
            const temp = renderer;
            renderer = game;
            game = temp;
        }

        this.renderer = renderer;
        this.game = game;

        // Quantidade total necessária de coletáveis para vencer o jogo
        this.collectiblesCount = objectivesConfig?.totalRequiredSlides 
            ?? objectivesConfig?.collectibles?.totalRequiredSlides 
            ?? (objectivesConfig?.collectibles?.length ? objectivesConfig.collectibles.length : 1);

        // Gerenciador central de colisões e visibilidade
        this.collisionManager = new CollisionManager();

        // 1. Instanciação das entidades do cenário
        const floorConf = environmentConfig.floor ?? { size: 60, repeatUV: 50 };
        this.floor = new Floor(floorConf.size, floorConf.repeatUV);

        // Objeto animado por transformações geométricas: Cubo
        const cubeConf = environmentConfig.centerCube ?? {
            dimensions: [1.5, 1.5, 1.5],
            initialPosition: [-3, 1.5, -5],
            color: [0.85, 0.25, 0.2, 1.0],
            rotationSpeed: 1.2,
            floatSpeed: 2.0,
            floatAmplitude: 0.3
        };
        this.centerCubeConf = cubeConf;
        this.centerCube = new Cube(
            cubeConf.dimensions[0], cubeConf.dimensions[1], cubeConf.dimensions[2],
            cubeConf.initialPosition,
            cubeConf.color,
            (cube, deltaTime) => {
                cube.rotationY += cubeConf.rotationSpeed * deltaTime;
                const nowSec = performance.now() / 1000.0;
                cube.position[1] = cubeConf.initialPosition[1] + Math.sin(nowSec * cubeConf.floatSpeed) * cubeConf.floatAmplitude;
                cube.updateModelMatrix();
            }
        );

        // Colisor AABB para o Cubo central (bloqueia movimento e visão)
        this.centerCubeCollider = AABBCollider.fromCube(
            cubeConf.initialPosition,
            cubeConf.dimensions,
            { parentEntity: this.centerCube, blocksMovement: true, blocksVision: true }
        );
        this.collisionManager.add(this.centerCubeCollider);

        // Objetos animados por transformações geométricas: Retângulos 2D (Páginas/Slides)
        const defaultCollectibleConf = {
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

        const rawCollectibles = Array.isArray(objectivesConfig.collectibles) && objectivesConfig.collectibles.length > 0
            ? objectivesConfig.collectibles
            : [defaultCollectibleConf];

        this.collectibles = rawCollectibles.map((conf, index) => {
            const pos = conf.initialPosition ?? defaultCollectibleConf.initialPosition;
            const baseY = pos[1] ?? 1.5;
            const dims = conf.dimensions ?? defaultCollectibleConf.dimensions;
            const rotSpeed = conf.rotationSpeed ?? defaultCollectibleConf.rotationSpeed;
            const floatSpeed = conf.floatSpeed ?? defaultCollectibleConf.floatSpeed;
            const floatAmplitude = conf.floatAmplitude ?? defaultCollectibleConf.floatAmplitude;
            const phaseOffset = index * 0.9;

            const rect = new Rectangle2D(
                dims[0], dims[1],
                pos,
                null, null,
                (r, deltaTime) => {
                    r.rotationY += rotSpeed * deltaTime;
                    const nowSec = performance.now() / 1000.0;
                    r.position[1] = baseY + Math.sin(nowSec * floatSpeed + phaseOffset) * floatAmplitude;
                    r.updateModelMatrix();
                },
                conf.emissiveColor ?? defaultCollectibleConf.emissiveColor,
                conf.emissiveIntensity ?? defaultCollectibleConf.emissiveIntensity
            );

            // Coletável com gatilho esférico (Trigger)
            const collectible = new Collectible(rect, { ...conf, id: conf.id ?? (index + 1) });
            this.collisionManager.add(collectible.collider);

            return {
                config: conf,
                rect,
                collectible,
                buffers: this.renderer.createMeshBuffers(rect)
            };
        });

        // Aliases de compatibilidade para o primeiro coletável
        this.centerRect = this.collectibles[0]?.rect ?? null;
        this.collectible = this.collectibles[0]?.collectible ?? null;

        // Pilares / referências adicionais de profundidade (estáticos)
        const pillarsList = environmentConfig.pillars ?? [
            { dimensions: [1, 3, 1], position: [-8, 1.5, -8], color: [0.3, 0.5, 0.8, 1.0] },
            { dimensions: [1, 3, 1], position: [ 8, 1.5, -8], color: [0.3, 0.8, 0.4, 1.0] },
            { dimensions: [1, 3, 1], position: [-8, 1.5,  8], color: [0.8, 0.7, 0.2, 1.0] },
            { dimensions: [1, 3, 1], position: [ 8, 1.5,  8], color: [0.7, 0.3, 0.8, 1.0] }
        ];
        this.pillars = pillarsList.map(p =>
            new Cube(p.dimensions[0], p.dimensions[1], p.dimensions[2], p.position, p.color)
        );

        // Colisores AABB para todos os pilares
        this.pillarColliders = this.pillars.map((pillar, i) => {
            const p = pillarsList[i];
            const aabb = AABBCollider.fromCube(p.position, p.dimensions, {
                parentEntity: pillar,
                blocksMovement: true,
                blocksVision: true
            });
            return this.collisionManager.add(aabb);
        });

        // 1b. Instanciação do Monstro (Modelo OBJ + Entidade + Colisor em Cápsula)
        this.monsterModel = null;
        this.monster = null;
        this.monsterBuffers = null;
        this.monsterAI = null;

        if (models.angel) {
            this.monsterModel = new ModelObject(
                models.angel,
                monsterConfig.initialPosition ?? [0, 0, -12],
                monsterConfig.color ?? [0.8, 0.8, 0.85, 1.0],
                null,
                monsterConfig.scale ?? [1, 1, 1]
            );
            this.monster = new Monster(this.monsterModel, monsterConfig);
            this.monsterBuffers = this.renderer.createMeshBuffers(this.monsterModel);
            this.monsterAI = new MonsterAI();

            // Adiciona o colisor do monstro ao gerenciador de física
            if (this.monster.collider) {
                this.collisionManager.add(this.monster.collider);
            }
        } else {
            console.warn("World: Modelo 'angel' não encontrado em models. Monstro não será renderizado.");
        }

        // 2. Criação dos buffers na GPU
        this.floorBuffers = this.renderer.createMeshBuffers(this.floor);
        this.cubeBuffers = this.renderer.createMeshBuffers(this.centerCube);
        this.rectBuffers = this.collectibles[0]?.buffers ?? null;
        this.pillarBuffers = this.pillars.map(p => this.renderer.createMeshBuffers(p));
    }

    update(deltaTime, player, camera, aspect) {
        // Atualiza a animação do cubo e reposiciona sua AABB
        this.centerCube.animate(deltaTime);
        if (this.centerCubeCollider) {
            this.centerCubeCollider.setFromCenterAndSize(
                this.centerCube.position,
                this.centerCubeConf.dimensions
            );
        }

        // Atualiza a animação de todos os slides e seus colisores esféricos se ainda não foram coletados
        for (let i = 0; i < this.collectibles.length; i++) {
            const item = this.collectibles[i];
            if (item.collectible && !item.collectible.collected) {
                item.rect.animate(deltaTime);
                item.collectible.syncCollider();

                // Detecção de gatilho de coleta (Player x Slide)
                if (player && player.collider) {
                    if (player.collider.intersects(item.collectible.collider)) {
                        item.collectible.collect();
                        this.collisionManager.remove(item.collectible.collider);
                        player.collectedCount++;
                        console.log(`[SLIDE COLETADO!] Total: ${player.collectedCount}/${this.collectiblesCount}`);
                        if (player.collectedCount >= this.collectiblesCount) {
                            if (this.game && typeof this.game.winGame === "function") {
                                this.game.winGame();
                            }
                        }
                    }
                }
            }
        }

        // Detecção de colisão física / proximidade letal Player x Monstro (Game Over)
        if (player && player.alive && this.monster) {
            const dx = player.camera.position[0] - this.monster.position[0];
            const dz = player.camera.position[2] - this.monster.position[2];
            const distToMonster = Math.hypot(dx, dz);

            const playerRadius = player.radius ?? 0.4;
            const monsterRadius = this.monster.radius ?? 0.5;
            const contactDistance = playerRadius + monsterRadius + 0.35; // ~1.25m
            const attackDistance = Math.max(contactDistance, this.monster.stopDistance ?? 1.5);

            const isColliding = (player.collider && this.monster.collider && player.collider.intersects(this.monster.collider)) ||
                                (distToMonster <= attackDistance);

            if (isColliding) {
                this.monster.state = "ATTACKING";
                player.kill();
                console.warn(`[WORLD] GAME OVER! Monstro alcançou o jogador a ${distToMonster.toFixed(2)}m!`);
            }
        }

        // Atualiza a IA e posição do monstro com resolução de obstáculos e LoS
        if (this.monster && this.monsterAI) {
            this.monsterAI.update(deltaTime, this.monster, player, camera, aspect, this.collisionManager);
        }
    }

    render(renderer) {
        // 1. Desenha o piso com textura
        renderer.drawMesh(this.floorBuffers, this.floor.modelMatrix, {
            texture: renderer.textures.floor
        });

        // 2. Desenha o cubo central animado com cor sólida
        renderer.drawMesh(this.cubeBuffers, this.centerCube.modelMatrix, {
            color: this.centerCube.color
        });

        // 3. Desenha os retângulos 2D (Páginas/Slides) apenas se ainda NÃO foram coletados
        for (let i = 0; i < this.collectibles.length; i++) {
            const item = this.collectibles[i];
            if (item.collectible && !item.collectible.collected) {
                renderer.drawMesh(item.buffers, item.rect.modelMatrix, {
                    texture: renderer.textures.pages,
                    first: 0,
                    count: 6,
                    emissiveColor: item.rect.emissiveColor,
                    emissiveIntensity: item.rect.emissiveIntensity
                });
                renderer.drawMesh(item.buffers, item.rect.modelMatrix, {
                    color: item.rect.backColor,
                    first: 6,
                    count: 6
                });
            }
        }

        // 4. Desenha os pilares estáticos com textura de parede
        for (let i = 0; i < this.pillars.length; i++) {
            renderer.drawMesh(this.pillarBuffers[i], this.pillars[i].modelMatrix, {
                texture: renderer.textures.walls
            });
        }

        // 5. Desenha o monstro (modelo OBJ) com cor sólida e iluminação de Phong
        if (this.monsterModel && this.monsterBuffers) {
            renderer.drawMesh(this.monsterBuffers, this.monsterModel.modelMatrix, {
                // texture: renderer.textures.statue
                color: this.monsterModel.color
            });
        }
    }
}

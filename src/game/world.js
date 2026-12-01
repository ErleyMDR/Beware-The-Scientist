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
        // const cubeConf = environmentConfig.centerCube ?? {
        //     dimensions: [1.5, 1.5, 1.5],
        //     initialPosition: [-3, 1.5, -5],
        //     color: [0.85, 0.25, 0.2, 1.0],
        //     rotationSpeed: 1.2,
        //     floatSpeed: 2.0,
        //     floatAmplitude: 0.3
        // };
        // this.centerCubeConf = cubeConf;
        // this.centerCube = new Cube(
        //     cubeConf.dimensions[0], cubeConf.dimensions[1], cubeConf.dimensions[2],
        //     cubeConf.initialPosition,
        //     cubeConf.color,
        //     (cube, deltaTime) => {
        //         cube.rotationY += cubeConf.rotationSpeed * deltaTime;
        //         const nowSec = performance.now() / 1000.0;
        //         cube.position[1] = cubeConf.initialPosition[1] + Math.sin(nowSec * cubeConf.floatSpeed) * cubeConf.floatAmplitude;
        //         cube.updateModelMatrix();
        //     }
        // );

        // Colisor AABB para o Cubo central (bloqueia movimento e visão)
        // this.centerCubeCollider = AABBCollider.fromCube(
        //     cubeConf.initialPosition,
        //     cubeConf.dimensions,
        //     { parentEntity: this.centerCube, blocksMovement: true, blocksVision: true }
        // );
        // this.collisionManager.add(this.centerCubeCollider);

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

        // Pilares / referências adicionais de profundidade (estáticos, apoiados no chão Y=0)
        const pillarsList = environmentConfig.pillars ?? [
            { dimensions: [0.95, 4.0, 0.95], collider: { radius: 0.5, height: 4.0 }, position: [-8, 0, -8], color: [0.3, 0.5, 0.8, 1.0] },
            { dimensions: [0.95, 4.0, 0.95], collider: { radius: 0.5, height: 4.0 }, position: [ 8, 0, -8], color: [0.3, 0.8, 0.4, 1.0] },
            { dimensions: [0.95, 4.0, 0.95], collider: { radius: 0.5, height: 4.0 }, position: [-8, 0,  8], color: [0.8, 0.7, 0.2, 1.0] },
            { dimensions: [0.95, 4.0, 0.95], collider: { radius: 0.5, height: 4.0 }, position: [ 8, 0,  8], color: [0.7, 0.3, 0.8, 1.0] }
        ];
        const pillarMeshKey = environmentConfig.pillarModel ?? "pillars";
        const selectedPillarMesh = models[pillarMeshKey] ?? models.pillars;

        this.pillars = pillarsList.map(p => {
            const basePos = [
                p.position?.[0] ?? 0,
                p.position?.[1] ?? 0,
                p.position?.[2] ?? 0
            ];
            if (selectedPillarMesh) {
                return new ModelObject(
                    selectedPillarMesh,
                    basePos,
                    p.color ?? [0.8, 0.8, 0.85, 1.0],
                    null,
                    p.scale ?? [1, 1, 1]
                );
            }
            const dims = p.dimensions ?? [0.95, 4.0, 0.95];
            return new Cube(
                dims[0], dims[1], dims[2],
                [basePos[0], basePos[1] + dims[1] * 0.5, basePos[2]],
                p.color ?? [0.8, 0.8, 0.85, 1.0],
                null,
                dims[1] / 2
            );
        });

        // Colisores em cápsula para todos os pilares (bloqueiam movimento e visão)
        this.pillarColliders = this.pillars.map((pillar, i) => {
            const p = pillarsList[i] ?? {};
            const colConf = p.collider ?? {};
            const scale = p.scale ?? [1, 1, 1];
            const scaleXZ = Math.max(Math.abs(scale[0] ?? 1), Math.abs(scale[2] ?? 1));
            const scaleY = Math.abs(scale[1] ?? 1);

            const defaultRadius = p.radius ?? ((p.dimensions?.[0] ?? 1.0) * 0.5);
            const defaultHeight = p.height ?? (p.dimensions?.[1] ?? 4.0);
            const radius = (colConf.radius ?? defaultRadius) * scaleXZ;
            const height = (colConf.height ?? defaultHeight) * scaleY;
            const basePos = [
                p.position?.[0] ?? 0,
                p.position?.[1] ?? 0,
                p.position?.[2] ?? 0
            ];

            const capsule = new CapsuleCollider(radius, height, basePos, {
                parentEntity: pillar,
                blocksMovement: true,
                blocksVision: true
            });
            return this.collisionManager.add(capsule);
        });

        // Estrutura do labirinto (gerada a partir de GameConfig.environment.maze)
        this.mazeLayout = environmentConfig.maze?.layout ?? null;
        const mazeWallConfigs = World.buildMazeWalls(environmentConfig.maze);
        this.mazeWallConfigs = mazeWallConfigs;
        this.mazeWalls = mazeWallConfigs.map(w =>
            new Cube(
                w.dimensions[0],
                w.dimensions[1],
                w.dimensions[2],
                w.position,
                w.color ?? [1.0, 1.0, 1.0, 1.0],
                null,
                w.tileUVSize ?? 3.0
            )
        );

        // Colisores AABB para todas as paredes do labirinto (bloqueiam movimento e visão)
        this.mazeWallColliders = this.mazeWalls.map((wall, i) => {
            const w = mazeWallConfigs[i];
            const aabb = AABBCollider.fromCube(w.position, w.dimensions, {
                parentEntity: wall,
                blocksMovement: true,
                blocksVision: true
            });
            return this.collisionManager.add(aabb);
        });

        // Posições navegáveis do labirinto para reposicionamento/teletransporte do monstro
        const subdivisions = monsterConfig.teleport?.subdivisionsPerCell ?? 2;
        this.navigablePositions = World.buildNavigablePositions(
            environmentConfig.maze,
            this.floor.half,
            subdivisions
        );

        // 1b. Instanciação do Monstro (Modelo OBJ + Entidade + Colisor em Cápsula)
        this.monsterModel = null;
        this.monster = null;
        this.monsterBuffers = null;
        this.monsterAI = null;

        const monsterModelKey = monsterConfig.model ?? "prof";
        const selectedMonsterMesh = models[monsterModelKey] ?? models.prof ?? models.angel;

        if (selectedMonsterMesh) {
            this.monsterModel = new ModelObject(
                selectedMonsterMesh,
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
            console.warn(`World: Modelo '${monsterModelKey}' não encontrado em models. Monstro não será renderizado.`);
        }

        // 2. Criação dos buffers na GPU
        this.floorBuffers = this.renderer.createMeshBuffers(this.floor);
        // this.cubeBuffers = this.renderer.createMeshBuffers(this.centerCube);
        this.rectBuffers = this.collectibles[0]?.buffers ?? null;
        this.pillarBuffers = this.pillars.map(p => this.renderer.createMeshBuffers(p));
        this.mazeWallBuffers = this.mazeWalls.map(w => this.renderer.createMeshBuffers(w));
    }

    /**
     * Gera proceduralmente as paredes do INTERIOR do labirinto a partir de um layout base.
     *
     * REGRA ABSOLUTA: As bordas (linha 0, última linha, coluna 0 e última coluna)
     * permanecem 100% intactas conforme o layout original; apenas os índices internos
     * (r de 1 até rows-2, c de 1 até cols-2) são gerados proceduralmente.
     *
     * @param {string[]} baseLayout - Layout base com as bordas definidas.
     * @param {object} [options={}]
     * @param {number} [options.cellSize=10]
     * @param {number} [options.braidFactor=0.3] - Proporção de paredes internas abertas para criar loops navegáveis.
     * @param {number[][]} [options.protectedWorldPositions=[]] - Posições [x, y, z] que devem permanecer livres.
     * @returns {string[]} Novo layout com bordas preservadas e interior procedural.
     */
    static generateProceduralMazeLayout(baseLayout, options = {}) {
        if (!Array.isArray(baseLayout) || baseLayout.length < 3) {
            return Array.isArray(baseLayout) ? [...baseLayout] : [];
        }

        const rows = baseLayout.length;
        const cols = baseLayout[0].length;
        if (cols < 3) return [...baseLayout];

        const cellSize = options.cellSize ?? 10;
        const braidFactor = Math.max(0, Math.min(1, options.braidFactor ?? 0.3));
        const protectedWorldPositions = options.protectedWorldPositions ?? [];

        // 1. Copia a matriz preservando integralmente as bordas originais
        const grid = baseLayout.map(row => row.split(""));

        // Inicializa APENAS o interior (1 .. rows-2, 1 .. cols-2) como paredes '#'
        for (let r = 1; r <= rows - 2; r++) {
            for (let c = 1; c <= cols - 2; c++) {
                grid[r][c] = "#";
            }
        }

        const isInterior = (r, c) => r >= 1 && r <= rows - 2 && c >= 1 && c <= cols - 2;

        // 2. Randomized DFS (Recursive Backtracker iterativo) nos nós ímpares internos
        const startR = 1;
        const startC = 1;
        grid[startR][startC] = ".";
        const stack = [[startR, startC]];
        const stepDirs = [
            [-2, 0],
            [2, 0],
            [0, -2],
            [0, 2]
        ];

        while (stack.length > 0) {
            const [r, c] = stack[stack.length - 1];
            const neighbors = [];

            for (let i = 0; i < stepDirs.length; i++) {
                const nr = r + stepDirs[i][0];
                const nc = c + stepDirs[i][1];
                if (isInterior(nr, nc) && grid[nr][nc] === "#") {
                    neighbors.push([nr, nc, r + stepDirs[i][0] / 2, c + stepDirs[i][1] / 2]);
                }
            }

            if (neighbors.length === 0) {
                stack.pop();
            } else {
                const chosen = neighbors[Math.floor(Math.random() * neighbors.length)];
                const [nr, nc, midR, midC] = chosen;
                grid[midR][midC] = ".";
                grid[nr][nc] = ".";
                stack.push([nr, nc]);
            }
        }

        // 3. Se a dimensão interna for par (ex: 20x20 -> último índice interno 18),
        //    abre passagens parciais na linha rows-2 e coluna cols-2 para evitar parede dupla fixa
        if ((rows - 2) % 2 === 0 && rows >= 4) {
            const r = rows - 2;
            for (let c = 1; c <= cols - 2; c++) {
                if (grid[r - 1][c] === "." && Math.random() < 0.55) {
                    grid[r][c] = ".";
                }
            }
        }
        if ((cols - 2) % 2 === 0 && cols >= 4) {
            const c = cols - 2;
            for (let r = 1; r <= rows - 2; r++) {
                if (grid[r][c - 1] === "." && Math.random() < 0.55) {
                    grid[r][c] = ".";
                }
            }
        }

        // 4. Braiding: abre algumas paredes internas (nunca nas bordas) para criar rotas alternativas e loops
        for (let r = 2; r <= rows - 3; r++) {
            for (let c = 2; c <= cols - 3; c++) {
                if (grid[r][c] !== "#") continue;

                const connectsHorizontal = grid[r][c - 1] === "." && grid[r][c + 1] === "." &&
                                           grid[r - 1][c] === "#" && grid[r + 1][c] === "#";
                const connectsVertical   = grid[r - 1][c] === "." && grid[r + 1][c] === "." &&
                                           grid[r][c - 1] === "#" && grid[r][c + 1] === "#";

                if ((connectsHorizontal || connectsVertical) && Math.random() < braidFactor) {
                    grid[r][c] = ".";
                }
            }
        }

        // 5. Protege pátio central e posições iniciais de entidades (Player, Monstro, Pilares)
        const halfRows = (rows - 1) / 2.0;
        const halfCols = (cols - 1) / 2.0;

        // Abre pátio central 4x4 (para grades >= 8) ou 2x2 garantindo área livre inicial
        const centerMinR = Math.max(1, Math.floor(halfRows) - 1);
        const centerMaxR = Math.min(rows - 2, Math.ceil(halfRows) + 1);
        const centerMinC = Math.max(1, Math.floor(halfCols) - 1);
        const centerMaxC = Math.min(cols - 2, Math.ceil(halfCols) + 1);

        for (let r = centerMinR; r <= centerMaxR; r++) {
            for (let c = centerMinC; c <= centerMaxC; c++) {
                grid[r][c] = ".";
            }
        }

        // Garante que qualquer posição protegida (ex: spawn do jogador/monstro/pilares) fique em célula aberta
        for (let i = 0; i < protectedWorldPositions.length; i++) {
            const pos = protectedWorldPositions[i];
            if (!pos) continue;
            const c = Math.round(pos[0] / cellSize + halfCols);
            const r = Math.round(pos[2] / cellSize + halfRows);
            if (isInterior(r, c)) {
                grid[r][c] = ".";
            }
        }

        // 6. Garantia de conectividade total (BFS a partir do centro)
        const cardinalDirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        const seedR = Math.max(1, Math.min(rows - 2, Math.floor(halfRows)));
        const seedC = Math.max(1, Math.min(cols - 2, Math.floor(halfCols)));
        grid[seedR][seedC] = ".";

        const floodFill = () => {
            const seen = Array.from({ length: rows }, () => Array(cols).fill(false));
            const q = [[seedR, seedC]];
            seen[seedR][seedC] = true;
            while (q.length > 0) {
                const [cr, cc] = q.shift();
                for (let d = 0; d < 4; d++) {
                    const nr = cr + cardinalDirs[d][0];
                    const nc = cc + cardinalDirs[d][1];
                    if (isInterior(nr, nc) && !seen[nr][nc] && grid[nr][nc] === ".") {
                        seen[nr][nc] = true;
                        q.push([nr, nc]);
                    }
                }
            }
            return seen;
        };

        let seen = floodFill();
        let safetyPasses = rows * cols;
        while (safetyPasses-- > 0) {
            let bridged = false;
            outerBridge: for (let r = 1; r <= rows - 2; r++) {
                for (let c = 1; c <= cols - 2; c++) {
                    if (grid[r][c] !== "#") continue;
                    let touchesSeen = false;
                    let touchesUnseen = false;
                    for (let d = 0; d < 4; d++) {
                        const nr = r + cardinalDirs[d][0];
                        const nc = c + cardinalDirs[d][1];
                        if (isInterior(nr, nc) && grid[nr][nc] === ".") {
                            if (seen[nr][nc]) touchesSeen = true;
                            else touchesUnseen = true;
                        }
                    }
                    if (touchesSeen && touchesUnseen) {
                        grid[r][c] = ".";
                        seen = floodFill();
                        bridged = true;
                        break outerBridge;
                    }
                }
            }
            if (!bridged) break;
        }

        // 7. Reafirma as bordas originais exatamente como fornecidas (regra absoluta)
        for (let c = 0; c < cols; c++) {
            grid[0][c] = baseLayout[0][c];
            grid[rows - 1][c] = baseLayout[rows - 1][c];
        }
        for (let r = 0; r < rows; r++) {
            grid[r][0] = baseLayout[r][0];
            grid[r][cols - 1] = baseLayout[r][cols - 1];
        }

        return grid.map(row => row.join(""));
    }

    /**
     * Constrói os descritores de paredes do labirinto ({ dimensions, position, tileUVSize })
     * a partir da configuração em GameConfig.environment.maze.
     */
    static buildMazeWalls(mazeConfig = {}) {
        const result = [];
        if (!mazeConfig) return result;

        const cellSize = mazeConfig.cellSize ?? 10;
        const wallHeight = mazeConfig.wallHeight ?? 4.0;
        const tileUVSize = mazeConfig.tileUVSize ?? 3.0;
        const wallY = wallHeight / 2.0;

        if (Array.isArray(mazeConfig.layout) && mazeConfig.layout.length > 0) {
            const rows = mazeConfig.layout.length;
            const cols = Math.max(...mazeConfig.layout.map(r => r.length));
            const visited = Array.from({ length: rows }, () => Array(cols).fill(false));

            const isWall = (r, c) =>
                r >= 0 && r < rows && c >= 0 && c < cols &&
                mazeConfig.layout[r][c] === "#" && !visited[r][c];

            const halfRows = (rows - 1) / 2.0;
            const halfCols = (cols - 1) / 2.0;

            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    if (!isWall(r, c)) continue;

                    // Expande largura horizontal (colunas)
                    let widthCells = 1;
                    while (isWall(r, c + widthCells)) {
                        widthCells++;
                    }

                    // Expande profundidade vertical (linhas) enquanto toda a faixa for '#'
                    let depthCells = 1;
                    outer: while (r + depthCells < rows) {
                        for (let k = 0; k < widthCells; k++) {
                            if (!isWall(r + depthCells, c + k)) {
                                break outer;
                            }
                        }
                        depthCells++;
                    }

                    for (let dr = 0; dr < depthCells; dr++) {
                        for (let dc = 0; dc < widthCells; dc++) {
                            visited[r + dr][c + dc] = true;
                        }
                    }

                    const w = widthCells * cellSize;
                    const d = depthCells * cellSize;
                    const centerCol = c + (widthCells - 1) / 2.0;
                    const centerRow = r + (depthCells - 1) / 2.0;
                    const x = (centerCol - halfCols) * cellSize;
                    const z = (centerRow - halfRows) * cellSize;

                    result.push({
                        dimensions: [w, wallHeight, d],
                        position: [x, wallY, z],
                        tileUVSize
                    });
                }
            }
        }

        if (Array.isArray(mazeConfig.walls)) {
            for (const wall of mazeConfig.walls) {
                if (!wall || !wall.dimensions || !wall.position) continue;
                result.push({
                    dimensions: wall.dimensions,
                    position: wall.position,
                    color: wall.color,
                    tileUVSize: wall.tileUVSize ?? tileUVSize
                });
            }
        }

        return result;
    }

    /**
     * Gera pontos navegáveis determinísticos sobre as células abertas do labirinto (layout),
     * evitando coordenadas aleatórias arbitrárias no espaço 3D.
     *
     * @param {object} [mazeConfig={}]
     * @param {number} [floorHalf=100]
     * @param {number} [subdivisions=2] - Subgrade interna por célula aberta (ex: 2 -> 2x2 pontos por célula)
     * @returns {number[][]} Lista de posições [x, 0, z]
     */
    static buildNavigablePositions(mazeConfig = {}, floorHalf = 100, subdivisions = 2) {
        const positions = [];
        const subs = Math.max(1, Math.floor(subdivisions));

        if (mazeConfig && Array.isArray(mazeConfig.layout) && mazeConfig.layout.length > 0) {
            const cellSize = mazeConfig.cellSize ?? 10;
            const rows = mazeConfig.layout.length;
            const cols = Math.max(...mazeConfig.layout.map(r => r.length));
            const halfRows = (rows - 1) / 2.0;
            const halfCols = (cols - 1) / 2.0;
            const step = cellSize / subs;

            for (let r = 0; r < rows; r++) {
                const rowStr = mazeConfig.layout[r];
                for (let c = 0; c < rowStr.length; c++) {
                    if (rowStr[c] === "#") continue;

                    const cellCenterX = (c - halfCols) * cellSize;
                    const cellCenterZ = (r - halfRows) * cellSize;
                    const startX = cellCenterX - cellSize / 2.0 + step / 2.0;
                    const startZ = cellCenterZ - cellSize / 2.0 + step / 2.0;

                    for (let sr = 0; sr < subs; sr++) {
                        for (let sc = 0; sc < subs; sc++) {
                            positions.push([
                                startX + sc * step,
                                0,
                                startZ + sr * step
                            ]);
                        }
                    }
                }
            }
            return positions;
        }

        // Fallback determinístico em grade caso não exista maze.layout
        const step = 5.0;
        const limit = Math.max(step, floorHalf - step);
        for (let x = -limit; x <= limit; x += step) {
            for (let z = -limit; z <= limit; z += step) {
                positions.push([x, 0, z]);
            }
        }
        return positions;
    }

    update(deltaTime, player, camera, aspect) {
        // Atualiza a animação do cubo e reposiciona sua AABB
        // this.centerCube.animate(deltaTime);
        // if (this.centerCubeCollider) {
        //     this.centerCubeCollider.setFromCenterAndSize(
        //         this.centerCube.position,
        //         this.centerCubeConf.dimensions
        //     );
        // }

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
                        if (this.game && typeof this.game.updateSlidesHUD === "function") {
                            this.game.updateSlidesHUD();
                        }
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

            // Impede que o jogador morra caso esteja sobrevoando o monstro em altitude no Modo Debug
            const playerFeetY = player.camera.position[1] - (player.eyeHeight ?? 1.7);
            const monsterTopY = this.monster.position[1] + (this.monster.height ?? 2.85);
            const withinVerticalReach = playerFeetY <= monsterTopY + 0.5;

            const playerRadius = player.radius ?? 0.4;
            const monsterRadius = this.monster.radius ?? 0.5;
            const contactDistance = playerRadius + monsterRadius + 0.35; // ~1.25m
            const attackDistance = Math.max(contactDistance, this.monster.stopDistance ?? 1.5);

            const isColliding = withinVerticalReach && (
                (player.collider && this.monster.collider && player.collider.intersects(this.monster.collider)) ||
                (distToMonster <= attackDistance)
            );

            if (isColliding) {
                this.monster.state = "ATTACKING";
                player.kill();
                console.warn(`[WORLD] GAME OVER! Monstro alcançou o jogador a ${distToMonster.toFixed(2)}m!`);
            }
        }

        // Atualiza a IA e posição do monstro com resolução de obstáculos, LoS e teletransporte navegável
        if (this.monster && this.monsterAI) {
            this.monsterAI.update(
                deltaTime,
                this.monster,
                player,
                camera,
                aspect,
                this.collisionManager,
                this.navigablePositions
            );
        }
    }

    _drawModel(renderer, modelObj, buffers, fallbackOptions = {}) {
        if (!modelObj || !buffers) return;
        if (modelObj.groups && modelObj.groups.length > 0) {
            for (let i = 0; i < modelObj.groups.length; i++) {
                const group = modelObj.groups[i];
                renderer.drawMesh(buffers, modelObj.modelMatrix, {
                    color: group.color,
                    emissiveColor: group.emissive,
                    emissiveIntensity: group.emissiveIntensity ?? 0.0,
                    first: group.first,
                    count: group.count
                });
            }
        } else {
            renderer.drawMesh(buffers, modelObj.modelMatrix, fallbackOptions);
        }
    }

    render(renderer) {
        // 1. Desenha o piso com textura
        renderer.drawMesh(this.floorBuffers, this.floor.modelMatrix, {
            texture: renderer.textures.floor?.color ?? renderer.textures.floor,
            normalMap: renderer.textures.floor?.normal ?? null
        });

        // 2. Desenha o cubo central animado com cor sólida
        // renderer.drawMesh(this.cubeBuffers, this.centerCube.modelMatrix, {
        //     color: this.centerCube.color
        // });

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

        const pillarFallback = {
            texture: renderer.textures.pillars?.color ?? renderer.textures.pillars,
            normalMap: renderer.textures.pillars?.normal ?? null
        };

        // 4. Desenha os pilares estáticos (materiais MTL quando disponíveis, ou textura fallback)
        for (let i = 0; i < this.pillars.length; i++) {
            this._drawModel(renderer, this.pillars[i], this.pillarBuffers[i], pillarFallback);
        }

        // 4b. Desenha as paredes do labirinto com bump mapping (normal map)
        for (let i = 0; i < this.mazeWalls.length; i++) {
            renderer.drawMesh(this.mazeWallBuffers[i], this.mazeWalls[i].modelMatrix, {
                texture: renderer.textures.walls?.color ?? renderer.textures.walls,
                normalMap: renderer.textures.walls?.normal ?? null
            });
        }

        // 5. Desenha o monstro (modelo OBJ com materiais MTL ou fallback texturizado/cor sólida)
        this._drawModel(renderer, this.monsterModel, this.monsterBuffers, pillarFallback);
    }
}

/**
 * GameConfig - Centralização de parâmetros e configurações do jogo
 * Não armazena estado de execução (ex: vida atual, posição mutável, slides já coletados),
 * apenas parâmetros estáticos, valores padrão e regras de inicialização.
 */

const collectSound = new Audio("src/assets/sound/651515__1bob__grab-item.wav");
const flashOn = new Audio("src/assets/sound/flash-on.wav");
const flashOff = new Audio("src/assets/sound/flash-off.wav");
const flashlightFailSound = new Audio("src/assets/sound/FlashError.ogg");


class GameConfig {
    constructor(overrides = {}) {
        this.general = {
            title: "3D Horror Maze - Slender / Weeping Angel",
            targetFPS: 60,
            canvasId: "glcanvas1",
            ...overrides.general
        };

        this.assets = {
            textures: {
                floor: {
                    color: "src/assets/textures/Fabric029_1K-JPG/Fabric029_1K-JPG_Color.jpg",
                    normal: "src/assets/textures/Fabric029_1K-JPG/Fabric029_1K-JPG_NormalGL.jpg"
                },
                walls: {
                    color: "src/assets/textures/Bricks073C_1K-JPG/Bricks073C_1K-JPG_Color.jpg",
                    normal: "src/assets/textures/Bricks073C_1K-JPG/Bricks073C_1K-JPG_NormalGL.jpg"
                },
                pillars: {
                    color: "src/assets/textures/Rock020_1K-JPG/Rock020_1K-JPG_Color.jpg",
                    normal: "src/assets/textures/Rock020_1K-JPG/Rock020_1K-JPG_NormalGL.jpg"
                },
                pages: "src/assets/textures/img.png"
            },
            models: {
                // angel: {
                //     obj: "src/assets/models/angel_statue_2.obj"
                // },
                prof: {
                    obj: "src/assets/models/professor.obj",
                    mtl: "src/assets/models/professor.mtl"
                },
                pillars: {
                    obj: "src/assets/models/coluna.obj",
                    mtl: "src/assets/models/coluna.mtl"
                }
            },
            ...overrides.assets
        };

        this.player = {
            initialPosition: [0, 1.7, 8],
            walkSpeed: 4.5,
            sprintSpeed: 6.25,
            totalSlides: 8,
            flashlightBattery: 1.0,
            onSoundEffect: flashOn,
            offSoundEffect: flashOff,
            failSoundEffect: flashlightFailSound,
            collider: {
                radius: 0.4,
                height: 1.8,
                eyeHeight: 1.7
            },
            ...overrides.player
        };

        this.camera = {
            initialYaw: -90.0, // olha para dentro do cenário (-Z)
            initialPitch: 0.0,
            fieldOfView: 60.0,
            near: 0.1,
            far: 150.0,
            mouseSensitivity: 0.15,
            ...overrides.camera
        };

        this.lighting = {
            ambient: {
                color: [0.08, 0.08, 0.12]
            },
            flashlight: {
                enabled: true,
                color: [1.0, 0.95, 0.8],
                intensity: 1.2,
                depletionRate: 0.025,
                replenishRate: 0.020,
                depletionCooldown: 2.0
            },
            ...overrides.lighting
        };

        this.environment = {
            floor: {
                size: 400,
                repeatUV: 50
            },
            // centerCube: {
            //     dimensions: [1.5, 1.5, 1.5],
            //     initialPosition: [-3, 1.5, -5],
            //     color: [0.85, 0.25, 0.2, 1.0],
            //     rotationSpeed: 1.2,
            //     floatSpeed: 2.0,
            //     floatAmplitude: 0.3
            // },
            pillars: [
                { dimensions: [0.95, 4.0, 0.95], collider: { radius: 0.5, height: 4.0 }, position: [-8, 0, -8], color: [0.3, 0.5, 0.8, 1.0] },
                { dimensions: [0.95, 4.0, 0.95], collider: { radius: 0.5, height: 4.0 }, position: [ 8, 0, -8], color: [0.3, 0.8, 0.4, 1.0] },
                { dimensions: [0.95, 4.0, 0.95], collider: { radius: 0.5, height: 4.0 }, position: [-8, 0,  8], color: [0.8, 0.7, 0.2, 1.0] },
                { dimensions: [0.95, 4.0, 0.95], collider: { radius: 0.5, height: 4.0 }, position: [ 8, 0,  8], color: [0.7, 0.3, 0.8, 1.0] }
            ],
            maze: {
                procedural: true,
                braidFactor: 0.3,
                cellSize: 10,
                wallHeight: 6.0,
                tileUVSize: 3.5,
                layout: [
                    "####################",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "#..................#",
                    "####################"
                ],
                walls: []
            },
            ...overrides.environment
        };

        this.monster = {
            model: "prof",
            initialPosition: [0, 0, -12],
            color: [0.8, 0.8, 0.85, 1.0],
            scale: [1.0, 1.0, 1.0],
            speed: 6.0,
            chaseSpeed: 8.5,
            stopDistance: 1.5,
            detectionDistance: 35.0,
            unfreezeDelay: 1.10,
            collider: {
                radius: 0.5,
                height: 2.2
            },
            visibility: {
                sampleRatios: [0.15, 0.50, 0.85], // parte inferior, centro do tronco, cabeça
                frustumMargin: 0.6                // margem conservadora (~raio do modelo OBJ)
            },
            teleport: {
                enabled: true,
                chaseRange: 20.0,
                outOfRangeDuration: 5.0,
                minDistance: 12.0,
                maxDistance: 18.0,
                cooldown: 25.0,
                requireOcclusion: true,          // padrão híbrido: fora do frustum + prioriza oclusão por parede
                subdivisionsPerCell: 2,
                debugLog: true
            },
            ...overrides.monster
        };

        const radius = (this.environment.maze.layout[0].length / 2) * this.environment.maze.cellSize;
        this.objectives = {
            totalRequiredSlides: 8,
            spawnRadius: radius,
            collectibles: [
                {
                    id: 1,
                    dimensions: [1.25, 1.0],
                    initialPosition: [3, 1.5, -5],
                    triggerRadius: 0.8,
                    emissiveColor: [0.7, 0.85, 1.0],
                    emissiveIntensity: 0.3,
                    rotationSpeed: 1.2,
                    floatSpeed: 2.0,
                    floatAmplitude: 0.3,
                    soundEffect: collectSound
                }
            ],
            ...overrides.objectives
        };
    }
}


const defaultDiff = new GameConfig();
const hardDiff = new GameConfig({
    lighting: {
        ambient: {
            color: [0.08, 0.08, 0.12]
        },
        flashlight: {
            enabled: true,
            color: [1.0, 0.95, 0.8],
            intensity: 1.2,
            depletionRate: 0.05,
            replenishRate: 0.015,
            depletionCooldown: 3.5
        },
    },

    monster: {
        model: "prof",
        initialPosition: [0, 0, -12],
        color: [0.8, 0.8, 0.85, 1.0],
        scale: [1.0, 1.0, 1.0],
        speed: 8.0,
        chaseSpeed: 12.5,
        stopDistance: 1.5,
        detectionDistance: 35.0,
        unfreezeDelay: 0.35,
        collider: {
            radius: 0.5,
            height: 2.2
        },
        visibility: {
            sampleRatios: [0.15, 0.50, 0.85], // parte inferior, centro do tronco, cabeça
            frustumMargin: 0.6                // margem conservadora (~raio do modelo OBJ)
        },
        teleport: {
            enabled: true,
            chaseRange: 20.0,
            outOfRangeDuration: 5.0,
            minDistance: 6.0,
            maxDistance: 12.0,
            cooldown: 10.0,
            requireOcclusion: false,          // padrão híbrido: fora do frustum + prioriza oclusão por parede
            subdivisionsPerCell: 2,
            debugLog: true
        },
    },

});
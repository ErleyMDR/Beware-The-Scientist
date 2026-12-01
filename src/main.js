// Chamada em body.onload: pré-carrega os assets enquanto o usuário está na tela de título

let __preloadPromise = null;
let __preloadedAssets = null;
let __gameStarting = false;

function isAssetsReady() {
    return Boolean(__preloadedAssets);
}

function getPreloadedAssets() {
    if (__preloadedAssets) {
        return Promise.resolve(__preloadedAssets);
    }
    if (!__preloadPromise) {
        const baseConfig = typeof defaultDiff !== "undefined" ? defaultDiff : new GameConfig();
        __preloadPromise = Game.preloadAssets(baseConfig)
            .then((assets) => {
                __preloadedAssets = assets;
                return assets;
            })
            .catch((err) => {
                __preloadPromise = null;
                throw err;
            });
    }
    return __preloadPromise;
}

function _launchGameWithAssets(assets, config) {
    if (!assets) {
        console.warn("Game was not able to start: assets unavailable.");
        return null;
    }

    const game = new Game(assets.canvas, assets.textures, assets.models, config);
    game.start();
    game.startGameplay();
    return game;
}

async function startGameWithDifficulty(difficulty = "normal") {
    if (window.__activeGame || __gameStarting) {
        return window.__activeGame ?? null;
    }

    const selectedConfig = difficulty === "hard"
        ? (typeof hardDiff !== "undefined" ? hardDiff : new GameConfig())
        : (typeof defaultDiff !== "undefined" ? defaultDiff : new GameConfig());

    __gameStarting = true;
    try {
        // Caminho síncrono quando o preload já concluiu (preserva gesto do usuário para pointer lock)
        if (__preloadedAssets) {
            return _launchGameWithAssets(__preloadedAssets, selectedConfig);
        }

        const assets = await getPreloadedAssets();
        return _launchGameWithAssets(assets, selectedConfig);
    } catch (err) {
        console.error(err);
        return null;
    } finally {
        __gameStarting = false;
    }
}

function init() {
    const hasTitleScreen = Boolean(document.getElementById("title-screen"));
    if (!hasTitleScreen) {
        startGameWithDifficulty("normal");
        return;
    }

    getPreloadedAssets().catch(console.error);
}

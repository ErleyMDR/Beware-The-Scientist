# Beware The Scientist

Jogo 3D de terror cômico desenvolvido para a disciplina de Computação Gráfica (2026.2), utilizando **WebGL 2 puro** (sem bibliotecas gráficas de alto nível como Three.js). No fim do semestre, você volta à universidade à noite para recuperar os slides da disciplina. O Professor Cientista está à espreita pelo labirinto e só avança quando sai do seu campo de visão.

## Como jogar e acessar

Você pode jogar diretamente pelo navegador no GitHub Pages:

- **Jogar online:** [https://erleymdr.github.io/Beware-The-Scientist/](https://erleymdr.github.io/Beware-The-Scientist/)

No menu inicial, clique em **Iniciar Jogo** e escolha a dificuldade **Normal** ou **Difícil**. Explore o labirinto, aproxime-se dos slides para coletá-los e acompanhe o contador na tela. Você vence ao recolher todos os slides. Se o Professor Cientista alcançar você, a partida termina. A lanterna ajuda a enxergar, mas possui bateria limitada (com recarga automática ao desligar e cooldown ao zerar).

| Controle | Ação |
| --- | --- |
| W, A, S, D ou setas | Andar |
| Mouse | Olhar ao redor |
| Clique na área do jogo | Capturar o cursor |
| Shift | Correr |
| F | Ligar ou desligar a lanterna |
| H | Mostrar ou ocultar o HUD |
| R | Reiniciar após a vitória ou a derrota |

Durante a perseguição, o Professor Cientista alterna entre **Flood Fill**, **Bresenham**, **Set Pixel**, **Rasterização**, **Viewport** e **Textura**. O navegador sintetiza a voz, e a legenda mostra o termo mesmo quando a síntese de voz está indisponível. A trilha *Fim de Semestre* toca em loop durante a partida. Passos, coleta, lanterna e captura têm efeitos próprios.

## Como rodar localmente

Você precisa de um navegador com suporte a WebGL 2 e de um servidor HTTP local (necessário para o carregamento de modelos `.obj`/`.mtl`, texturas e áudios via `fetch`). Com Python 3 instalado, execute:

```bash
git clone https://github.com/ErleyMDR/ErleyMDR.github.io.git
cd ErleyMDR.github.io
python -m http.server 8000
```

Abra [http://localhost:8000](http://localhost:8000). No Windows, se o comando `python` não estiver disponível, use `py -m http.server 8000`.

## Arquitetura do projeto

O código segue uma separação modular em JavaScript puro, sem bundler:

- **Configuração (`src/config/GameConfig.js`):** centraliza os parâmetros estáticos de cena, jogador, câmera, iluminação, geração do labirinto e perfis de dificuldade (`defaultDiff` e `hardDiff`).
- **Inicialização (`src/main.js`):** pré-carrega texturas e modelos `.obj`/`.mtl` em segundo plano na tela inicial via `Game.preloadAssets()` e instancia a partida ao selecionar a dificuldade.
- **Orquestração (`src/game/game.js`):** gerencia o ciclo de estados (`TITLE`, `PLAYING`, `GAME_OVER`, `GAME_WON`), HUD, atalhos globais e o loop principal (`update` + `render`).
- **Cena e Entidades (`src/game/world.js`, `entities.js`, `geometry.js`):** gera o interior procedural do labirinto preservando as bordas, posiciona os coletáveis aleatoriamente, cria as malhas (`Floor`, `Cube`, `Rectangle2D`, `ModelObject`) e coordena a interação entre `Player`, `Monster` e `Collectible`.
- **Pipeline WebGL 2 (`src/graphics/renderer.js`, `camera.js`):** `WebGLRenderer` compila shaders GLSL ES 3.00, cria VBOs/IBOs e renderiza objetos texturizados, com normal map ou com cores sólidas/materiais `.mtl`; `FPSCamera` calcula a matriz de visualização em primeira pessoa.
- **Física e IA (`src/physics/`, `src/ai/MonsterAI.js`):** colisores (`AABBCollider`, `SphereCollider`, `CapsuleCollider`) e `CollisionManager` tratam movimentação com deslizamento em paredes/pilares e raycasting; `MonsterAI` combina verificação de frustum e linha de visão multiponto (15%, 50% e 85% da altura) com perseguição e teletransporte controlado.

## Atendimento aos requisitos do trabalho (Jogo 3D)

### Requisitos Gerais
- **Câmera com projeção perspectiva:** `FPSCamera` ([`camera.js`](src/graphics/camera.js)) combinada com `Mat4.perspective` ([`math-utils.js`](src/util/math-utils.js)) em `Game.render()`.
- **Iluminação de Phong com fonte de luz móvel:** fragment shader em [`renderer.js`](src/graphics/renderer.js) calcula reflexão ambiente, difusa, especular e emissiva (Phong/Blinn-Phong) com holofote móvel (`uLightPos`, `uLightDir`) acoplado à lanterna do jogador.
- **Objeto animado por transformações geométricas:** os slides coletáveis (`Rectangle2D` em [`geometry.js`](src/game/geometry.js) e [`world.js`](src/game/world.js)) são animados continuamente por rotação no eixo Y e translação senoidal vertical via matriz de modelo (`uModel`).
- **Objetos com textura e com cor sólida:** piso, paredes do labirinto (com normal mapping) e face frontal dos slides usam texturas (`uUseTexture = 1`), enquanto o verso dos slides e os grupos `.mtl` dos modelos (`professor.mtl` e `coluna.mtl`) usam cor sólida (`uColor` com `uUseTexture = 0`).
- **WebGL puro e bibliotecas permitidas:** renderização realizada exclusivamente com a API nativa **WebGL 2** (`canvas.getContext("webgl2")`), sem engines gráficas de alto nível (como Three.js). O HTML5 `<canvas>` é utilizado apenas para obtenção do contexto e eventos nativos de teclado/mouse (Pointer Lock), e os utilitários matemáticos ([`math.js`](src/util/math.js) e [`math-utils.js`](src/util/math-utils.js)) restringem-se a operações de álgebra linear (`Vec3`, `Mat4`).

### Requisitos Específicos do Jogo 3D
- **Câmera livre com movimentação pelo ambiente:** câmera em primeira pessoa com movimentação pelo labirinto (`WASD`/setas e corrida com `Shift`), rotação por mouse e resolução de colisões contra paredes e pilares.
- **Modelos 3D em OBJ com leitor próprio:** carregamento de modelos externos gratuitos em formato `.obj`/`.mtl` (`professor.obj` e `coluna.obj`) através de um parser próprio implementado em [`objreader.js`](src/util/objreader.js) (`ObjReader`), sem bibliotecas de terceiros, incluindo leitura de materiais `.mtl` e cálculo automático de normais quando ausentes no `.obj`.

## Estrutura do código

| Caminho | Responsabilidade |
| --- | --- |
| [`index.html`](index.html) e [`styles.css`](styles.css) | Menu, seleção de dificuldade, Lore, HUD e legendas |
| [`src/main.js`](src/main.js) | Pré-carregamento dos recursos e início da partida por dificuldade |
| [`src/game/`](src/game/) | Loop principal, cenário procedural, entidades, geometrias e coleta de slides |
| [`src/graphics/`](src/graphics/) | Câmera em primeira pessoa, renderizador WebGL 2 (Phong) e animações |
| [`src/ai/MonsterAI.js`](src/ai/MonsterAI.js) | Detecção de visibilidade, perseguição e teletransporte do Professor Cientista |
| [`src/physics/`](src/physics/) | Colisores (AABB, Esfera, Cápsula), raycasting e resolução de movimento |
| [`src/util/`](src/util/) | Leitor próprio de OBJ/MTL (`objreader.js`) e álgebra linear (`math-utils.js`, `math.js`) |
| [`src/config/GameConfig.js`](src/config/GameConfig.js) | Perfis de dificuldade (`defaultDiff` / `hardDiff`) e parâmetros do jogo |
| [`src/assets/`](src/assets/) | Modelos `.obj`/`.mtl`, texturas e sons |

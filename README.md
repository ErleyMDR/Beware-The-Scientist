# Beware The Scientist

Jogo 3D de terror cômico desenvolvido para a disciplina de Computação Gráfica (2026.2). No fim do semestre, você volta à universidade à noite para recuperar os slides da disciplina. O Professor Cientista está à espreita pelo labirinto e só avança quando sai do seu campo de visão.

## Como jogar

Escolha a dificuldade **Normal** ou **Difícil** no menu. Explore o labirinto, aproxime-se dos slides para coletá-los e acompanhe o contador na tela. Você vence ao recolher todos os slides. Se o Professor Cientista alcançar você, a partida termina. A lanterna ajuda a enxergar, mas tem bateria limitada.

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

Você precisa de um navegador com WebGL 2 e de um servidor HTTP local. Com Python 3 instalado, rode estes comandos no terminal:

```bash
git clone https://github.com/ErleyMDR/ErleyMDR.github.io.git
cd ErleyMDR.github.io
python -m http.server 8000
```

Abra [http://localhost:8000](http://localhost:8000). No Windows, se o comando `python` não estiver disponível, use `py -m http.server 8000`. O servidor permite que o jogo carregue modelos e outros recursos pelo navegador.

## O que o projeto implementa de Computação Gráfica

- Câmera em primeira pessoa com projeção em perspectiva.
- Renderização em WebGL com iluminação de Phong e uma fonte de luz móvel que acompanha a lanterna.
- Texturas, transformações geométricas e animação de objetos da cena.
- Carregamento de modelos OBJ e materiais MTL com leitor implementado no projeto.
- Labirinto gerado por código, colisões e verificação de visibilidade para controlar a perseguição.

## Estrutura do código

| Caminho | Responsabilidade |
| --- | --- |
| [`index.html`](index.html) e [`styles.css`](styles.css) | Menu, Lore, HUD e legendas |
| [`src/main.js`](src/main.js) | Carregamento dos recursos e início da partida |
| [`src/game/`](src/game/) | Partida, cenário, entidades e coleta de slides |
| [`src/graphics/`](src/graphics/) | Câmera, renderização e animação |
| [`src/ai/MonsterAI.js`](src/ai/MonsterAI.js) | Visibilidade e perseguição do Professor Cientista |
| [`src/physics/`](src/physics/) | Colisores e testes de interseção |
| [`src/util/objreader.js`](src/util/objreader.js) | Leitura de OBJ e MTL |
| [`src/config/GameConfig.js`](src/config/GameConfig.js) | Dificuldade e parâmetros do jogo |
| [`src/assets/`](src/assets/) | Modelos, texturas e sons |

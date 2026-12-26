# Visão: onde está o tabuleiro

`worker.js` recebe `frame` e `boardPrior` e responde `boardCorners` (com `oriented`, `stable`, `residualPx` e `occluded`) e `frameDone`, conforme as interfaces v5.

```js
const vision = new Worker('src/vision/worker.js', { type: 'module' });
```

## Como funciona
1. **Acha sozinho** (`finder.js`): detecta os cruzamentos das casas na imagem inteira, monta a grade e escolhe o encaixe 8x8.
2. **Acompanha** (`lines.js`): quadro a quadro, segue os 49 cruzamentos internos.
3. **Orientação:** o primeiro resultado sai com `oriented: false` e cantos em sentido horário. O comando `setWhiteSide` diz o lado das brancas. a8 precisa ser casa clara; um lado a 90° do certo é ignorado.
4. **`stable` e `occluded`** (`stability.js`): `stable: false` só em quadro borrado de verdade (borrão acima de 0,45 casa), com o contraste muito caído ou com mais de 40 casas cobertas. A cabeça se mexendo, sozinha, não descarta. Mão ou braço na frente sai como `stable: true` com as casas em `occluded`; quem lê as peças deve ignorar essas casas.
5. **Posição prevista** (`boardPrior`, da Câmera/AR, antes do `frame` de mesmo `frameId`): procura as linhas perto do previsto e devolve `source: "lines"` com `residualPx` (distância média entre previsto e achado), ou `source: "pose"` com os cantos previstos se não achar. Com previsão o lado das brancas não é perguntado de novo; só `recalibrate` apaga.
6. **Marcadores impressos** (`markers.js`): opcionais. Com eles não é preciso tocar no lado das brancas. Quadrado preto de 60 mm; a folha atual da fase 1 (32 mm) falha com a cabeça virando.

`setCorners` (a8, h8, h1, a1) continua valendo como plano B. Depois de calibrar com marcadores, o Worker devolve `{type:'layout'}`, que a página pode guardar e reenviar.

## Mão como guia
`boardCorners.hand = { state: 'none' | 'over' | 'left', squares }`. Compara cada casa, já alinhada ao tabuleiro, com o quadro anterior: 3 casas vizinhas ou mais mudando são mão. `over` enquanto ela está sobre o tabuleiro; `left` sai uma vez, no primeiro momento calmo, com as casas por onde passou e as que ficaram diferentes. É só prioridade: quem lê confere as 64.

Medido nas 9 fotos reais com mão **desenhada** (um tom liso) e alinhamento tremido de propósito: a mão foi vista e a saída avisada em 9 de 9; alarmes falsos em 180 quadros sem mão: 0 com erro de 0,03, 0,07 e 0,12 casa. Custo: cerca de 3 ms por quadro num computador. A ponta da mão pode ficar uma casa de fora. Não testado com mão de verdade.

## Vista de ângulo
Calibrado de frente, em simulação (507 quadros, `revisao/regressao/angulos.py`, um quadro isolado), o contorno escorregava uma fileira para a moldura do tabuleiro a 10–30° para um lado (até 19,5 casas erradas por quadro). Com a correção: até 0,4 casa errada por quadro a ±30° para os lados, três luzes. Olhando 20° mais baixo que na calibração ainda há 1 a 1,6 casa errada por quadro, e a 30° mais baixo a leitura falha.

## Medições
Nada disto foi testado rodando no óculos. Os tempos são de um computador; no Quest devem ser várias vezes maiores.

- **9 fotos reais do Quest 3S** (sem marcadores, tabuleiro verde e creme, posição inicial): cantos achados sozinho em 9 de 9, com diferença de até 0,05 casa em relação a um ajuste a partir de cantos marcados à mão. São as mesmas fotos usadas para ajustar o código, então não medem como ele se sai em fotos novas, outra luz ou outro tabuleiro. As fotos não estão no repositório.
- **Mão e braço simulados sobre as 9 fotos**, cabeça parada: todas seguem `stable`, com 8 a 12 casas em `occluded`; sem a mão, nenhuma casa é dada como coberta.
- **Previsão deslocada de 0,3 a 2,3 casas nas 9 fotos** (54 casos): o tabuleiro certo foi achado em todos.
- **Simulação com movimento** (`node sim/compare.js`): certo (pior canto a menos de 0,2 casa) em 100% dos quadros com pico de 30°/s, 96% a 90°/s (o resto sem resposta) e 8% a 180°/s (4% errado, o resto sem resposta). Leitura quadro a quadro só com marcadores não acha nada a 90°/s por causa do borrão.

## Limites conhecidos
- A busca automática precisa de tabuleiro inteiro na imagem e das casas claras e escuras com bom contraste. Com muitas peças no meio do jogo há menos cruzamentos; se perder, mantém o lado das brancas quando o tabuleiro reaparece no mesmo lugar.
- Só contam como cobertas manchas de 3 casas vizinhas ou mais: uma ponta de dedo sobre 1 ou 2 casas passa; quem confere o lance legal precisa recusar.
- Cópia de js-aruco2 (MIT) em `vendor/`, convertida para módulo ES.

## Testes
`node --test src/vision/test/*.test.js`

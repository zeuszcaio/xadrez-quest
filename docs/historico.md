# Histórico do projeto

Do primeiro pedido até a versão em teste. Todo o trabalho até aqui foi feito em 26/12/2026, e os
horários são de Brasília.

Em cada resultado está dito **onde ele foi medido**:

- **No óculos:** o autor do projeto testou no Meta Quest 3S.
- **Nas fotos:** 9 fotos tiradas pelo Quest, quase todas da mesma posição inicial. Também serviram
  para ajustar o código, então não medem como ele se sai em fotos novas. As fotos não estão no
  repositório.
- **Simulado:** computador, quadros desenhados por código ou emulador WebXR.

## O pedido

Uma página que roda no navegador do Quest 3S, vê um tabuleiro de xadrez real, reconhece as peças e
mostra o melhor lance, só para treino. Sem APK, Unity, backend ou PC ligado; funcionando sem internet
depois da primeira carga; uma branch e um PR por fase; publicação no GitHub Pages.

Plano aprovado com cinco ajustes: tratar o movimento da cabeça como o risco principal; testar na
fase 1 também o modo avião, o vídeo em AR com a cabeça em movimento e a velocidade de um modelo;
meta de reconhecimento de no máximo 1 casa errada por posição (20 posições ou mais, 2 luzes, fotos
fora do treino); treino como fase própria; e a seta caindo na casa certa depois de levantar e voltar.

## Versões

Cada publicação no site tem um número, em ordem. Os endereços não mudaram. Uma publicação nova num
mesmo endereço substitui a anterior.

| Versão | Publicada em 26/12 | Endereço | O que trouxe |
|---|---|---|---|
| V1.0 | 11:24 | `/` | Teste de viabilidade (fase 1) |
| V1.1 | 11:50 | `/` | Opção de resolução 1728×1728 no teste |
| V1.2 | 12:31 | `/partida/` | Primeira partida jogável |
| V1.3 | 12:55 | `/etapa1/` | Painéis baixos e arrastáveis, lado das brancas automático |
| V1.4 | 13:39 | `/treinador/` | Calibração única, seta, histórico, leitura em movimento |
| V1.5 | 14:36 | `/treinador-teste/` | Contorno corrigido (PR 16) |
| V1.6 | 14:44 | `/treinador-teste/` | Respostas rápidas e "perdi a sequência" (PR 17) |
| V1.7 | 16:51 | `/treinador-teste/` | Lado do jogador, bipes, FEN, motor a 1,5 s, mão como guia (PR 23) |
| V1.8 | 18:31 | `/treinador-teste/` | Ângulo de visão no relatório e Salvar diagnóstico (PR 24) |
| V1.9 | 19:35 | `/treinador-teste/` | Contorno visto de lado (PR 26) |
| V1.10 | 19:47 | `/treinador-teste/` | Leitura de cor retreinada (PR 25) |

## Fase 1: viabilidade

[PR 1](https://github.com/zeuszcaio/xadrez-quest/pull/1), no ar às 11:24 (V1.0; a V1.1, às 11:50, só acrescentou uma resolução).

**No óculos (aprovada às 11:51):**

| Medida | Resultado |
|---|---|
| Câmera dentro do AR | 1280×960, cerca de 30 quadros/s, maior pausa de 0,09 s com a cabeça em movimento |
| AR | média de 87 quadros/s, mínima de 58 |
| Modelo de teste (WebGPU) | 116 a 137 ms por leitura |
| Modelo de teste (WASM) | 227 a 940 ms |

Não foram testados: marcadores impressos (não havia como imprimir), aquecimento e modo avião.

## Fase 2: reconhecer os lances

**O primeiro modelo não serviu.** O classificador das 13 classes, treinado só com imagens geradas
por computador ([PR 4](https://github.com/zeuszcaio/xadrez-quest/pull/4)), errou em média 17,8 das 64
casas **nas fotos**: acertou todas as vazias, mas só 43% das peças.

**Decisão: modo partida.** Em vez de identificar o tipo de cada peça, o app parte da posição inicial,
lê só "vazia, branca ou preta" e deduz o lance pelas regras. As 340 fotos de treino previstas não
foram pedidas. A meta de reconhecimento por tipo de peça continua sem ser atingida.

A leitura de cor com o modelo antigo errava 4,6 casas por foto, principalmente peça branca em casa
clara (39 certas de 72). Com calibração das cores na posição inicial e um modelo menor de 3 classes,
caiu para 0,11 casa por foto **nas fotos** ([PR 8](https://github.com/zeuszcaio/xadrez-quest/pull/8)).

**Sem marcadores.** O tabuleiro passou a ser achado pelas próprias linhas
([PR 7](https://github.com/zeuszcaio/xadrez-quest/pull/7)): 9 de 9 **nas fotos**.

A primeira partida jogável saiu às 12:32 em `/partida/` (V1.2)
([PR 5](https://github.com/zeuszcaio/xadrez-quest/pull/5), com
[6](https://github.com/zeuszcaio/xadrez-quest/pull/6), 7 e 8). Antes do teste, a indicação do lado
das brancas (tocar na imagem) se mostrou confusa; a versão seguinte passou a descobrir o lado pelas
cores e só pedir confirmação.

**No óculos (12:45, `/partida/`):** os lances foram bem reconhecidos. Pedidos: tabuleiro fixo com
uma calibração só, leitura que não trave com o movimento da cabeça, seta sobre o tabuleiro real,
painéis na altura da mesa e histórico.

## Fase 3: tabuleiro fixo, seta e histórico

- **Painéis** ([PR 9](https://github.com/zeuszcaio/xadrez-quest/pull/9), `/etapa1/`, V1.3, 12:56): mais
  baixos, arrastáveis, com o lugar lembrado. Testado só no emulador.
- **Calibração única** com âncora WebXR e pose da cabeça
  ([PR 10](https://github.com/zeuszcaio/xadrez-quest/pull/10)).
- **Histórico**, desfazer e retomada ([PR 11](https://github.com/zeuszcaio/xadrez-quest/pull/11)).
- **Leitura em movimento** e casas cobertas pela mão
  ([PR 12](https://github.com/zeuszcaio/xadrez-quest/pull/12) e
  [13](https://github.com/zeuszcaio/xadrez-quest/pull/13)).
- **Seta** sobre o tabuleiro real ([PR 14](https://github.com/zeuszcaio/xadrez-quest/pull/14), que
  entrou junto com os anteriores pelo [PR 15](https://github.com/zeuszcaio/xadrez-quest/pull/15)).

A primeira junção leu menos que a versão já testada (54 de 56 lances): o app via mão onde não havia e
confundiu um roque grande com um lance de torre. A publicação foi segurada até o conserto. A versão
saiu às 13:40 em `/treinador/` (V1.4).

**No óculos (`/treinador/`), três problemas:**

1. Com resposta rápida do adversário, dois lances chegavam juntos, o app perdia a posição e a dica
   sumia.
2. Muitos lances não eram entendidos.
3. O contorno do tabuleiro em AR saía do lugar ao inclinar o olhar.

**A simulação tinha aprovado essa versão.** Ela não reproduzia um tabuleiro calibrado fora do lugar.
Depois do teste, um cenário com esse deslocamento entrou na bateria.

## Correções depois do teste

[PR 16](https://github.com/zeuszcaio/xadrez-quest/pull/16) e
[PR 17](https://github.com/zeuszcaio/xadrez-quest/pull/17), em `/treinador-teste/`: V1.5 (14:36) e V1.6 (14:44).

- **Contorno.** Causa provável (não confirmada no óculos): cantos marcados um pouco fora do plano do
  tabuleiro. Agora a imagem vale mais que a previsão pela pose, o toque é mostrado por uma bolinha e
  há botões para subir e descer o contorno.
- **Lances rápidos.** Sequências de 2 ou 3 lances, aviso "perdi a sequência" e "Continuar daqui", sem
  recalibrar.

**Simulado, ainda não testado no óculos:**

| Medida, com o tabuleiro calibrado fora do lugar | Antes | Depois |
|---|---|---|
| Lances lidos | 0 de 8 | 8 de 8 |
| Tempo com o contorno mais de 0,3 casa fora | 92% | 33% |

Do lance até a confirmação: de 3,3 s para 2,4 s. Com leitura lenta (940 ms), ainda há erros quando
há roque grande com a mão na frente.

## Itens novos: lado, bipes, motor e mão

Pedidos das 16:17, publicados em `/treinador-teste/` às 16:51 (V1.7)
([PR 23](https://github.com/zeuszcaio/xadrez-quest/pull/23), com
[18](https://github.com/zeuszcaio/xadrez-quest/pull/18),
[19](https://github.com/zeuszcaio/xadrez-quest/pull/19),
[21](https://github.com/zeuszcaio/xadrez-quest/pull/21) e
[22](https://github.com/zeuszcaio/xadrez-quest/pull/22)). `/treinador/` não mudou.
O teste seguinte no óculos tratou do ângulo de visão (abaixo); estes itens ainda não têm resultado
confirmado.

- Dica só para o lado escolhido, com o motor parado na vez do adversário.
- Bipes diferentes para lance confirmado e sequência perdida, com opção de desligar.
- FEN no painel, tempo e profundidade do motor no relatório.
- Cálculo do motor de 0,8 s para 1,5 s.
- Mão como prioridade: a imagem indica por quais casas a mão passou, e o lance ainda precisa bater
  com as regras. As 64 casas continuam conferidas.

**Por que o motor parecia fraco:** não foi achado defeito. Ele roda sem limite de nível, o FEN leva
vez, roque e en passant, e dica de posição antiga é descartada. A causa provável, **não
confirmada**, é a posição do app diferente da do tabuleiro (um lance lido errado ou a vez trocada).
A profundidade no óculos ainda não foi medida.

**Ficou de fora:** seguir a mão do próprio jogador pelo rastreamento de mãos do WebXR. A detecção
pela imagem cobre a passagem de qualquer mão.

**Simulado:**

- Da mão sair até o lance entrar: cerca de 0,8 s com a mão como guia e 0,93 s sem (2 rodadas de 8
  lances, mão desenhada, nenhum lance errado nos dois casos).
- Profundidade do motor de 20 a 23 com 1,5 s, no computador.
- 98 testes passam.

## Bateria de lances simulados

4 partidas, 56 lances (capturas, roques, en passant, promoção), passando pela visão, pelo modelo e
pelo xadrez reais. Os scripts dessa bateria ainda não estão no repositório.

| Versão | Câmera parada | Câmera mudando | Lances errados |
|---|---|---|---|
| `/partida/` | 56 | 49 | 0 |
| `/treinador/` | 56 | 51 | 0 |
| `main` com os PRs 25 e 26 | 56 | 52 | 0 |
| O mesmo, com peça branca pálida | 54 | 52 | 0 |

Ela não testa mão sobre o tabuleiro, borrão de movimento, a página nem o AR.

## Leitura vista de ângulo

**No óculos (18:13, `/treinador-teste/`):** fora da visão de frente o app errava, principalmente
peça branca em casa clara. Meta pedida: pelo menos 20° para cada lado da posição de calibração (30°
se custar pouco), também olhando mais de cima ou mais baixo, sem piorar de frente.

**Causa.** O erro de cor não se repetiu com o contorno certo: quase nenhum até 30° para os lados (até 0,4
casa errada por leitura na simulação) e nenhum nas fotos reais a 32°. Visto de lado, o contorno achado na imagem escorregava uma
fileira para a moldura do tabuleiro, e as casas eram lidas no lugar errado. É a causa mais provável
do que se viu no óculos, **ainda não confirmada** lá.

- [PR 24](https://github.com/zeuszcaio/xadrez-quest/pull/24), publicado às 18:31 (V1.8): ângulo de visão no
  relatório e botão **Salvar diagnóstico** (recorte do tabuleiro, contorno e as 64 leituras; nada é
  enviado sozinho). Nenhum diagnóstico do óculos foi analisado ainda.
- [PR 26](https://github.com/zeuszcaio/xadrez-quest/pull/26), publicado às 19:35 (V1.9): cada fileira de
  fora precisa ter casas inequívocas, o que impede o contorno de escorregar para a moldura.
- [PR 25](https://github.com/zeuszcaio/xadrez-quest/pull/25), publicado às 19:47 (V1.10): leitura de cor
  retreinada para contorno torto, olhar mais baixo e peça branca pálida. A primeira tentativa foi
  barrada na revisão por piorar com branca pálida (42 de 56 lances, contra 51).

**Simulado, calibrando só de frente, casas erradas por leitura:**

| Olhar | Resultado |
|---|---|
| 10°, 20° e 30° para um lado, só com o PR 26 | de 6,6, 4,0 e 2,1 para 0,1 ou menos |
| 30° mais baixo, só com o PR 25 | de cerca de 7 para 3 |

**Limite com tudo junto (simulado):** 30° para cada lado; 10° mais baixo funciona bem; 20° mais baixo
erra cerca de 0,8; 30° mais baixo falha; 30° mais alto, com reflexo, erra até 2,9. A meta de 20° na
inclinação para baixo ainda não foi atingida por inteiro. 104 testes passam.

## Ainda sem teste ou pendente

- Seta na casa certa no óculos, inclusive depois de levantar e voltar.
- Correções do contorno, lances rápidos e itens novos no óculos.
- A leitura vista de ângulo no óculos, depois dos PRs 25 e 26.
- A detecção da mão com uma mão de verdade.
- Modo avião no óculos (suposto funcionando por enquanto; conferir na fase 4).
- Aquecimento do óculos.
- Marcadores impressos.
- Outras luzes, outro tabuleiro e outras peças.
- A ponta de um dedo sobre 1 ou 2 casas não é reconhecida como mão.
- O cache offline de `src/pwa/` e a página de licenças ainda não estão ligados à página (ver
  [offline.md](offline.md)).

## Outras decisões

- **Repositório público**, para publicar de graça no GitHub Pages, com aprovação do autor antes.
- **GPL-3.0**, porque o projeto distribui o Stockfish (ver [licencas.md](licencas.md)).
- **Dados sintéticos próprios.** O ChessReD proíbe uso comercial e não foi usado no treino.
- **Cada etapa em uma pasta nova**, para sempre haver uma versão anterior funcionando.
- **Módulos separados com [interfaces](interfaces.md) combinadas** e revisão antes de cada merge.

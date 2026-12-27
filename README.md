# xadrez-quest

Treinador de xadrez em realidade aumentada no navegador do Meta Quest 3S: vê um tabuleiro real,
acompanha os lances e mostra o melhor. Uso só para treino, sem integração com partidas online. Tudo
roda no óculos; não há servidor próprio.

A história completa, com as decisões e o resultado de cada teste, está em
[docs/historico.md](docs/historico.md).

## Endereços

| Versão | Link | O que é | Testado no óculos |
|---|---|---|---|
| V1.10 | [/treinador-teste/](https://zeuszcaio.github.io/xadrez-quest/treinador-teste/) | Correções e itens novos (lado, bipes, mão como guia, ângulo) | Sim, errava fora da visão de frente; a correção ainda não foi testada |
| V1.4 | [/treinador/](https://zeuszcaio.github.io/xadrez-quest/treinador/) | Calibração, seta e histórico | Sim, com problemas no contorno e em lances rápidos |
| V1.2 | [/partida/](https://zeuszcaio.github.io/xadrez-quest/partida/) | Primeira partida, só pela imagem, com diagrama | Sim, lances bem reconhecidos |
| V1.3 | [/etapa1/](https://zeuszcaio.github.io/xadrez-quest/etapa1/) | Ajuste dos painéis | Não |
| V1.1 | [/](https://zeuszcaio.github.io/xadrez-quest/) | Teste de viabilidade da fase 1 | Sim |

A lista de todas as versões está no [histórico](docs/historico.md#versões).

## Como usar

1. Monte a posição inicial, com boa luz.
2. Abra o link no navegador do óculos, toque em **Abrir câmera** (permita também as câmeras do
   headset) e depois em **Entrar em AR**.
3. Toque em **Calibrar tabuleiro** e marque os 4 cantos das casas, sem a borda, encostando no
   tabuleiro.
4. Olhe o tabuleiro de alguns ângulos até aparecer **Ajuste pronto** e jogue.
5. No `/treinador-teste/`, escolha no painel o seu lado; a dica só aparece na sua vez.
6. Para relatar um problema, toque em **Copiar relatório**.

`/partida/` não tem calibração: basta olhar o tabuleiro inteiro e confirmar o lado das brancas.

## Como funciona

A página acha o tabuleiro pelas linhas, lê cada casa como vazia, branca ou preta (cores calibradas na
posição inicial) e aceita um lance quando as regras explicam a mudança. O Stockfish calcula a dica.

| Pasta | Conteúdo |
|---|---|
| `src/ar/` | Câmera, AR, calibração, painéis e seta |
| `src/vision/` | [Localização do tabuleiro](src/vision/README.md) |
| `src/model/`, `ml/` | [Leitura das peças e treino](ml/README.md) |
| `src/chess/` | [Regras, dedução de lances, motor e painel](src/chess/README.md) |
| `src/pwa/`, `docs/` | [Cache offline](docs/offline.md), [licenças](docs/licencas.md), [interfaces](docs/interfaces.md) |

## Rodar e testar

`python3 -m http.server` e abrir `http://localhost:8000`.

`node --test src/*/test/*.test.js`

O site é publicado pelo GitHub Pages a partir da branch `fase-1-viabilidade`; um merge na `main` não
publica nada.

## Licença

GPL-3.0 (ver `LICENSE`), porque o projeto distribui o Stockfish. Componentes de terceiros e suas
licenças: [docs/licencas.md](docs/licencas.md).

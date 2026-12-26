# xadrez-quest

Treinador de xadrez em realidade aumentada no navegador do Meta Quest 3S. Uso só para
treino, sem integração com partidas online. Tudo roda no óculos; não há servidor próprio.

## Fase 1: viabilidade

Testa no óculos: a câmera de passthrough dentro de `immersive-ar` (resolução, FPS, zoom,
fotos), o vídeo com a cabeça em movimento, a detecção de 4 marcadores ArUco impressos, a
velocidade de um modelo de teste no ONNX Runtime Web e o funcionamento em modo avião.
**Ainda não foi testada num Quest.**

### Como testar no 3S

1. Opcional, mas recomendado: imprima `marcadores.html` em 100% e ponha um em cada canto
   do tabuleiro, por fora.
2. Abra o link no navegador do óculos e espere aparecer **Pronto para usar sem internet**
   (são cerca de 55 MB na primeira vez).
3. Toque em **Abrir câmera**. No pedido de permissão, marque também **câmeras do headset**.
4. Toque em **Entrar em AR**. Fique parado olhando o tabuleiro, tire fotos de 40 a 70 cm em
   dois ou três ângulos, depois mexa a cabeça de um lado para o outro por uns 20 segundos.
5. Toque em **Testar modelo** e espere os tempos aparecerem (até 1 minuto).
6. Saia do AR, baixe as fotos e use **Copiar relatório**.
7. Ligue o modo avião, recarregue a página e repita os passos 3 e 4.

O que observar: dá para distinguir as 6 peças e as 2 cores no zoom? A imagem congela ou
borra ao mexer a cabeça? Os marcadores continuam sendo achados? O óculos esquenta?

## Rodar localmente

`python3 -m http.server` e abrir `http://localhost:8000`.

## Licença

GPL-3.0 (ver `LICENSE`), porque o projeto vai distribuir o Stockfish. `vendor/` contém o
three.js (MIT), o ONNX Runtime Web (MIT) e o
js-aruco2 (MIT), cada um com sua licença ao lado. `models/` tem o YOLOX (Apache-2.0), usado
só para medir velocidade.

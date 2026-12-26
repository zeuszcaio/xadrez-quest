// Substituto do módulo Visão até ele sair: não procura nem acompanha o tabuleiro,
// só devolve os cantos que o usuário marcou (ordem a8, h8, h1, a1).
let corners = null;

onmessage = ({ data }) => {
  if (data.type === 'frame') {
    data.image.close();
    postMessage({
      type: 'boardCorners', frameId: data.frameId, t: data.t, corners,
      oriented: corners !== null, confidence: corners ? 1 : 0, source: 'manual',
    });
    postMessage({ type: 'frameDone', from: 'vision', frameId: data.frameId, dropped: false });
  } else if (data.type === 'command') {
    if (data.name === 'setCorners') corners = data.corners;
    else if (data.name === 'recalibrate' && data.target !== 'ar') corners = null;
  }
};

// Web Worker (new Worker(url, { type: 'module' })). Protocol of interfaces v5:
// receives `frame`, `boardPrior` and `command`; returns `boardCorners` for every frame and `frameDone`.
// Extra: {type:'layout'} comes out after a calibration (the page may store it) and goes in to restore it.
import { createBoardLocator } from './locator.js';

let locator = createBoardLocator();
let canvas, ctx, savedLayout;

self.onmessage = ({ data }) => {
  if (data.type === 'command') return locator.command(data);
  if (data.type === 'boardPrior') return locator.setPrior(data);
  if (data.type === 'layout') { locator = createBoardLocator({ layout: data.layout }); return; }
  if (data.type !== 'frame') return;
  const { frameId, t, width, height, image } = data;
  let dropped = false;
  try {
    if (!canvas || canvas.width !== width || canvas.height !== height) {
      canvas = new OffscreenCanvas(width, height);
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    ctx.drawImage(image, 0, 0, width, height);
    self.postMessage(locator.locate(frameId, t, ctx.getImageData(0, 0, width, height)));
    if (locator.markers.calibrated && locator.markers.layout !== savedLayout) {
      savedLayout = locator.markers.layout;
      self.postMessage({ type: 'layout', layout: savedLayout });
    }
  } catch (error) {
    dropped = true;
    console.warn('Visão: quadro descartado', error);
    self.postMessage({ type: 'boardCorners', frameId, t, corners: null, oriented: false, stable: false, confidence: 0, source: 'markers', residualPx: null, occluded: [] });
  } finally {
    image.close();
    self.postMessage({ type: 'frameDone', from: 'vision', frameId, dropped });
  }
};

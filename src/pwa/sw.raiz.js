// Content the root sw.js gets when the full cache replaces the phase 1 test
// service worker. The root belongs to the Camera and AR module (see docs/offline.md).
importScripts('./src/pwa/precache.js', './src/pwa/sw-core.js');
self.xqPwa.start(self.XQ_PRECACHE);

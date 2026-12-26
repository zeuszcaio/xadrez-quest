// Conteúdo que o sw.js da raiz passa a ter quando o cache completo entrar no lugar do
// service worker de teste da fase 1. A raiz é do módulo Câmera e AR (ver docs/offline.md).
importScripts('./src/pwa/precache.js', './src/pwa/sw-core.js');
self.xqPwa.start(self.XQ_PRECACHE);

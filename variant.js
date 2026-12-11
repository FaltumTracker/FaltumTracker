// Welche Variante läuft: 'web' (Browser, immer mit Demo-Sensoren), 'release' (App wie veröffentlicht)
// oder 'demo' (App mit Demo-Sensoren zum Testen). Im Git steht 'web'. scripts/variante.mjs überschreibt
// die Kopie in der iPhone- bzw. Android-App. Alles außer 'demo' heißt in der App: ohne Demo.
window.FALTUM_VARIANT = 'web';

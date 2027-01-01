// Bündelt alles in eine einzige, offline lauffähige index.html
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false, legalComments: 'inline' });
const js = r.outputFiles[0].text.replaceAll('</script', '<\\/script');
writeFileSync('index.html', readFileSync('src/page.html', 'utf8').replace('/*APP*/', () => js));
console.log('index.html', Math.round(js.length / 1024), 'KB');

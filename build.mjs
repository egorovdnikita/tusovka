import {buildSync} from 'esbuild';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

// JSX собирается вместе. Модули API и данные подменяются для каждого режима отдельно.
export function compileApp({review=false,showSamples=false}={}){
  const {outputFiles}=buildSync({
    absWorkingDir:fileURLToPath(new URL('.',import.meta.url)),
    entryPoints:['src/app.jsx'],bundle:true,write:false,
    platform:'browser',format:'esm',target:'es2022',charset:'utf8',
    // Условие вычисляется до сборки. В обычный JS данные предпросмотра не попадут.
    define:{'import.meta.localPreview':String(review),'import.meta.showSamples':String(review||showSamples)},
    loader:{'.svg':'dataurl'},
    jsxFactory:'createElement',jsxFragment:'Fragment',
    external:['*.mjs','*/vendor/ui.js']
  });
  return new Map([['assets/app.js',Buffer.from(outputFiles[0].contents)]]);
}

if(import.meta.main){
  for(const [path,js] of compileApp())writeFileSync(new URL(path,import.meta.url),js);
}

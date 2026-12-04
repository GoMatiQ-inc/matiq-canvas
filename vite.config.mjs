import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath,URL} from 'node:url';
export default defineConfig({plugins:[react()],base:'./',resolve:{alias:{'@canvas-blends':fileURLToPath(new URL('./src/design-blends.mjs',import.meta.url)),'@':fileURLToPath(new URL('./vendor/doory/frontend/src',import.meta.url))}},build:{outDir:'src/design-dist',emptyOutDir:true,cssCodeSplit:false,rollupOptions:{input:'src/design-entry.tsx',output:{entryFileNames:'canvas-design.js',chunkFileNames:'chunks/[name]-[hash].js',assetFileNames:asset=>asset.names?.some(n=>n.endsWith('.css'))?'canvas-design.css':'assets/[name]-[hash][extname]'}},target:'es2022'},worker:{format:'es'}});

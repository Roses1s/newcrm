// ТОЛЬКО ДЛЯ СТЕНДА В ПЕСОЧНИЦЕ: загрузка wasm-движка Prisma в Node.
import fs from 'node:fs';
const buf = fs.readFileSync(new URL('./query_engine_bg.wasm', import.meta.url));
export default Promise.resolve({ default: new WebAssembly.Module(buf) });

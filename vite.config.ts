import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// One self-contained dist/index.html: data, fonts and shaders inlined, no network calls at runtime.
export default defineConfig({ base: "./", plugins: [viteSingleFile()] });

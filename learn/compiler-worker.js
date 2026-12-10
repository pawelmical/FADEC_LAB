/* global importScripts, clangWasmToolchain */
// Version-pinned WebAssembly assets are downloaded only for the first compilation.
const vendorUrl = '../vendor/clang/clang-wasm-toolchain.global.js';
const assetUrl = 'https://cdn.jsdelivr.net/npm/@live-codes/clang-wasm@0.3.0/assets/';
let initializing;
let build = 0;

async function compile(source) {
  if (!initializing) {
    importScripts(vendorUrl);
    initializing = clangWasmToolchain.createToolchain({
      baseUrl: assetUrl,
      onProgress: progress => postMessage({ progress }),
    }).catch(error => {
      initializing = undefined;
      throw new Error('Nie udało się pobrać narzędzi Clang. Sprawdź połączenie i spróbuj ponownie. ' + error.message);
    });
  }
  const toolchain = await initializing;
  const { runtime } = toolchain;
  const dir = 'fadec_' + ++build;
  const input = dir + '/input.c';
  const obj = dir + '/controller.o';
  const wasm = dir + '/controller.wasm';
  const { raw, error } = await toolchain.lock(() => toolchain.captureCompilerOutput(async () => {
    await runtime.compile({
      input, code: source, obj, language: 'C',
      compileArgs: ['-std=c17', '-ffreestanding', '-fno-builtin', '-Wall', '-Wextra', '-Wno-unused-function'],
    });
    const lld = await runtime.getModule(runtime.assetUrls.lld);
    await runtime.run(lld, true, 'wasm-ld', '--no-entry', '--fatal-warnings', '--max-memory=2097152',
      '--export=tick', '--export=get_fuel', '--export=get_starter', '--export=get_ignition', '-o', wasm, obj);
  }));
  const diagnostics = clangWasmToolchain.compilerDiagnostics(raw).join('\n');
  if (error) throw new Error(diagnostics || error.message);
  return { bytes: Uint8Array.from(runtime.memfs.getFileContents(wasm)), diagnostics };
}

self.onmessage = async ({ data: { id, source } }) => {
  try {
    const { bytes, diagnostics } = await compile(source);
    postMessage({ id, bytes, diagnostics }, [bytes.buffer]);
  } catch (error) {
    postMessage({ id, error: error.message });
  }
};

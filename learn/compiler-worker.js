const t = new URLSearchParams(location.search).get('lang') === 'en'
  ? (_, en) => en : pl => pl;
/* global importScripts, clangWasmToolchain, fflate */
const vendor = new URL('../vendor/clang/', self.location.href);
const compilerAssets = new URL('assets-0.3.0/', vendor);
let initializing;
let build = 0;

function requireGzipSupport() {
  if (typeof DecompressionStream === 'function') return;
  if (typeof TransformStream !== 'function') {
    throw new Error(t('Ta przeglądarka nie obsługuje strumieni potrzebnych do odczytu kompilatora. Spróbuj w aktualnej wersji przeglądarki.', 'Your browser lacks the streaming support needed to load the compiler. Try an up-to-date browser.'));
  }
  importScripts(new URL('fflate-0.8.2.umd.js', vendor).href);
  self.DecompressionStream = class GzipDecompressionStream {
    constructor(format) {
      if (format !== 'gzip') throw new TypeError(t('Obsługiwany format kompresji to gzip.', 'Only gzip compression is supported.'));
      let gzip;
      const stream = new TransformStream({
        start(controller) {
          gzip = new fflate.Gunzip(chunk => controller.enqueue(chunk));
        },
        transform(chunk) {
          gzip.push(chunk);
        },
        flush() {
          gzip.push(new Uint8Array(), true);
        },
      });
      this.readable = stream.readable;
      this.writable = stream.writable;
    }
  };
}

async function initialize() {
  if (typeof WebAssembly !== 'object') {
    throw new Error(t('Kompilator wymaga WebAssembly. Sprawdź ustawienia przeglądarki lub otwórz warsztat w innej przeglądarce.', 'The compiler requires WebAssembly. Check your settings or try another browser.'));
  }
  if (!self.isSecureContext) {
    throw new Error(t('Otwórz warsztat przez HTTPS albo lokalnie pod adresem localhost.', 'Open the workshop over HTTPS or on localhost.'));
  }
  requireGzipSupport();
  try {
    importScripts(new URL('clang-wasm-toolchain.global.js', vendor).href);
    return await clangWasmToolchain.createToolchain({
      baseUrl: compilerAssets.href,
      onProgress: progress => postMessage({ progress }),
    });
  } catch (error) {
    throw new Error(t('Nie udało się uruchomić Clang. Odśwież stronę, sprawdź połączenie i ponów próbę.\n\n', 'Clang could not start. Check your connection, refresh and try again.\n\n') + error.message);
  }
}

async function compile(source) {
  initializing ??= initialize().catch(error => {
    initializing = undefined;
    throw error;
  });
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
  if (error) {
    if (diagnostics.includes('undefined symbol: fadec_step')) {
      throw new Error(t('Zdefiniuj funkcję Outputs fadec_step(Inputs in). Jej szablon znajdziesz po wybraniu „Przywróć kod początkowy”.\n\n', 'Define Outputs fadec_step(Inputs in). Select “Restore starter code” for a template.\n\n') + diagnostics);
    }
    throw new Error(diagnostics || error.message);
  }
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

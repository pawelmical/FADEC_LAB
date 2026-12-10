export class WorkerClient {
  constructor(url, options, timeout, onProgress) {
    this.url = url;
    this.options = options;
    this.timeout = timeout;
    this.onProgress = onProgress;
    this.sequence = 0;
  }

  call(request, timeout = this.timeout) {
    if (this.pending) throw new Error('Zaczekaj na zakończenie trwającej operacji.');
    if (!this.worker) {
      this.worker = new Worker(this.url, this.options);
      this.worker.onmessage = ({ data }) => {
        if (typeof data.progress === 'number') {
          this.onProgress?.(data.progress);
          return;
        }
        if (this.pending?.id !== data.id) return;
        if (data.error) this.settle(new Error(data.error));
        else this.settle(null, Object.hasOwn(data, 'value') ? data.value : data);
      };
      this.worker.onerror = event => this.stop(event.message || 'Nie udało się uruchomić wątku przeglądarki.');
    }
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop('Przekroczono limit czasu operacji. Sprawdź połączenie lub pętlę w kodzie.'), timeout);
      this.pending = { id, timer, resolve, reject };
      try {
        this.worker.postMessage({ ...request, id });
      } catch (error) {
        this.settle(error);
      }
    });
  }

  settle(error, value) {
    if (!this.pending) return;
    const { timer, resolve, reject } = this.pending;
    clearTimeout(timer);
    this.pending = null;
    if (error) reject(error);
    else resolve(value);
  }

  stop(reason = 'Operacja przerwana.') {
    this.worker?.terminate();
    this.worker = null;
    this.settle(new Error(reason));
  }
}

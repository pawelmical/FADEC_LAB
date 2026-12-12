import { english, t } from './locale.js';
export class WorkerClient {
  constructor(url, options, timeout, onProgress) {
    this.url = url;
    if (english) this.url.searchParams.set('lang', 'en');
    this.options = options;
    this.timeout = timeout;
    this.onProgress = onProgress;
    this.sequence = 0;
  }

  call(request, timeout = this.timeout) {
    if (this.pending) throw new Error(t('Zaczekaj na zakończenie trwającej operacji.', 'Wait for the current operation to finish.'));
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
      this.worker.onerror = event => this.stop(event.message || t('Nie udało się uruchomić wątku przeglądarki.', 'Browser worker failed to start.'));
    }
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop(t('Przekroczono limit czasu operacji. Sprawdź połączenie lub pętlę w kodzie.', 'Operation timed out. Check your connection or look for an infinite loop.')), timeout);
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

  stop(reason = t('Operacja przerwana.', 'Operation canceled.')) {
    this.worker?.terminate();
    this.worker = null;
    this.settle(new Error(reason));
  }
}

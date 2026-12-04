import { analyze } from './analysis';
import type { Options } from './types';

self.onmessage = (event: MessageEvent<{ text: string; options: Options }>) => {
  try {
    self.postMessage({ result: analyze(event.data.text, event.data.options) });
  } catch {
    self.postMessage({ error: true });
  }
};

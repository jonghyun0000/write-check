import { fileURLToPath } from 'node:url';
// Only the deployed operating system needs an ONNX native runtime.
const modelFiles = ['./.ai-model/*', './node_modules/onnxruntime-node/bin/napi-v6/' +
  process.platform + '/' + process.arch + '/*'];
const unusedRuntimes = ['linux', 'darwin', 'win32'].flatMap(platform =>
  ['x64', 'arm64'].filter(arch => platform !== process.platform || arch !== process.arch)
    .map(arch => './node_modules/onnxruntime-node/bin/napi-v6/' + platform + '/' + arch + '/**/*'));
/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['unpdf', 'pdfjs-dist', 'onnxruntime-node'],
  outputFileTracingIncludes: {
    '/api/check': modelFiles,
    '/api/advanced': modelFiles,
    '/api/import': ['./node_modules/pdfjs-dist/package.json', './node_modules/pdfjs-dist/cmaps/**/*', './node_modules/unpdf/dist/pdfjs.mjs'],
  },
  outputFileTracingExcludes: {'/*': unusedRuntimes},
  outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)),
  poweredByHeader: false,
  trailingSlash: true,
  devIndicators: false,
};
export default nextConfig;

import { fileURLToPath } from 'node:url';
/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['unpdf', 'pdfjs-dist'],
  outputFileTracingIncludes: {
    '/api/import': ['./node_modules/pdfjs-dist/package.json', './node_modules/pdfjs-dist/cmaps/**/*', './node_modules/unpdf/dist/pdfjs.mjs'],
  },
  outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)),
  poweredByHeader: false,
  trailingSlash: true,
  devIndicators: false,
};
export default nextConfig;

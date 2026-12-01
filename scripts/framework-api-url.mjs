// Match Vite's linked workspace module URL in any checkout, including CI.
// URL.pathname keeps spaces and other reserved path characters percent-encoded.
export function actualCoreUrl(host, baseURL, coreFile = new URL('../packages/core/dist/index.js', import.meta.url)) {
  return new URL(host === 'angular' ? '/main.js' : `/@fs${coreFile.pathname}`, baseURL).href;
}

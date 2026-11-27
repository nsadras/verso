// TikZJax compiles in a virtual filesystem. Its fallback loader normally accepts
// arbitrary URLs: restrict it to the packaged TeX assets, never notebook APIs.
const assetRoot = new URL('.', self.location.href)
const fetchAsset = self.fetch.bind(self)
self.fetch = (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input, self.location.href)
  const name = url.pathname.slice(assetRoot.pathname.length)
  if (url.origin !== assetRoot.origin || !url.pathname.startsWith(assetRoot.pathname)
    || url.search || url.hash || !/^(?:tex\.wasm\.gz|core\.dump\.gz|tex_files\/[\w.-]+\.gz)$/.test(name)) {
    return Promise.reject(new Error('Only bundled TeX assets can be read.'))
  }
  return fetchAsset(url.href, { ...options, method: 'GET', credentials: 'omit', redirect: 'error' })
}
importScripts(new URL('run-tex.js', assetRoot).href)

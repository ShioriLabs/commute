/** Wrangler bundles .wasm imports as WebAssembly.Module. */
declare module '*.wasm' {
  const module: WebAssembly.Module
  export default module
}

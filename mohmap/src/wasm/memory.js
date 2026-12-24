// Memory grows while other threads run. Each looks at it through views that have a length, and on Node 24 a thread learns of a
// new length only some time later: until then an address in the new part is "invalid", or what is written there is lost. Growing by nothing
// brings the thread's own view up to date at once. From Node 26 on the views grow by themselves (GROWABLE_ARRAYBUFFERS).
if (!WebAssembly.Memory.prototype.toResizableBuffer) {
  let last;
  growMemViews = () => { wasmMemory.grow(0); const now = wasmMemory.buffer; if (now !== last) { last = now; updateMemoryViews(); } };
}

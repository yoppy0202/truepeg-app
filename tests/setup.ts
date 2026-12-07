// テストでは実際の通信をしない。fetch を使うテストは vi.stubGlobal("fetch", ...) で差し替える（差し替えがあればそちらが優先）。
// 背景の順番待ち（Pool quote・Jupiter）が、テストの途中で本物の RPC・API に当たらないようにする。
globalThis.fetch = (async () => {
  throw new Error("network disabled in tests");
}) as typeof fetch;

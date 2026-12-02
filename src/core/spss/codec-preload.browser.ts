// Browser builds skip eager loading of legacy East Asian / Windows codepage tables
// so the initial bundle stays under ~150KB. Legacy tables are fetched on demand via ensureSpssCodecLoaded().
export {};

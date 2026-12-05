const F = window.__FAKE;
export function initializeApp(cfg, name = '[DEFAULT]') { F.apps[name] = { name, cfg }; return F.apps[name]; }
export function getApps() { return Object.values(F.apps); }
export function getApp(name = '[DEFAULT]') { return F.apps[name]; }

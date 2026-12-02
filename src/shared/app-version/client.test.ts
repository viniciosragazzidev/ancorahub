// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { APP_VERSION_META, checkAppVersion, compareAppVersion, NEW_VERSION_EVENT, refreshIfSameVersion, resetAppVersionCheck } from "./client";

function setPageVersion(version: string) {
  document.head.innerHTML = `<meta name="${APP_VERSION_META}" content="${version}">`;
}

function serverVersion(version: string | null, ok = true) {
  vi.stubGlobal("fetch", vi.fn(async () => {
    if (version === null) throw new TypeError("Failed to fetch");
    return { ok, json: async () => ({ version }) } as Response;
  }));
}

beforeEach(() => {
  resetAppVersionCheck();
  setPageVersion("build-a");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("versão no ar antes do refresh em segundo plano", () => {
  it("compara a versão da página com a do servidor", () => {
    expect(compareAppVersion("a", "a")).toBe("same");
    expect(compareAppVersion("a", "b")).toBe("new");
    expect(compareAppVersion("a", null)).toBe("offline");
    expect(compareAppVersion(null, "b")).toBe("same");
    expect(compareAppVersion("dev", "b")).toBe("same");
  });

  it("mesma versão: faz o refresh", async () => {
    serverVersion("build-a");
    const refresh = vi.fn();
    expect(await refreshIfSameVersion(refresh)).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("deploy novo no ar: não recarrega e avisa uma vez", async () => {
    serverVersion("build-b");
    const refresh = vi.fn();
    const onNew = vi.fn();
    window.addEventListener(NEW_VERSION_EVENT, onNew);
    expect(await refreshIfSameVersion(refresh)).toBe(false);
    expect(await refreshIfSameVersion(refresh)).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
    expect(onNew).toHaveBeenCalledOnce();
    window.removeEventListener(NEW_VERSION_EVENT, onNew);
  });

  it("servidor reiniciando (erro ou fora do ar): pula o refresh", async () => {
    serverVersion("build-a", false);
    const refresh = vi.fn();
    expect(await refreshIfSameVersion(refresh)).toBe(false);
    resetAppVersionCheck();
    serverVersion(null);
    expect(await checkAppVersion()).toBe("offline");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("guarda a resposta por 15 s para não perguntar a cada evento", async () => {
    serverVersion("build-a");
    await checkAppVersion(Date.now());
    await checkAppVersion(Date.now());
    expect(fetch).toHaveBeenCalledOnce();
  });
});

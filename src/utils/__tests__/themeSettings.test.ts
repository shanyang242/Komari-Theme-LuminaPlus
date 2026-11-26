import { describe, expect, it } from "vitest";
import {
  canViewCosts,
  normalizeThemeSettings,
  shouldShowAdminEntry,
} from "@/utils/themeSettings";

describe("normalizeThemeSettings", () => {
  it("normalizes per-node single-ping overrides", () => {
    const resolved = normalizeThemeSettings({
      homepagePingNodeTaskIds: {
        "node-a": 4,
        "node-b": null,
        "node-c": -1,
      },
    });

    expect(resolved.homepagePingNodeTaskIds).toEqual({
      "node-a": 4,
      "node-b": null,
    });
    expect(normalizeThemeSettings({}).homepagePingNodeTaskIds).toEqual({});
  });

  it("normalizes homepage multi-ping settings", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.enableHomepageMultiPing).toBe(false);
    expect(defaults.homepageMultiPingTaskIds).toEqual([]);
    expect(defaults.homepageMultiPingNodeTaskIds).toEqual({});

    const resolved = normalizeThemeSettings({
      enableHomepageMultiPing: true,
      homepageMultiPingTaskIds: [3, -1, -4, 1, 3, 2],
      homepageMultiPingNodeTaskIds: {
        "node-a": [4, -1, 6],
        "node-b": [1, 2],
      },
    });
    expect(resolved.enableHomepageMultiPing).toBe(true);
    expect(resolved.homepageMultiPingTaskIds).toEqual([3, -1, 1]);
    expect(resolved.homepageMultiPingNodeTaskIds).toEqual({ "node-a": [4, -1, 6] });
  });

  it("normalizes manually configured merchant links without deriving favicons", () => {
    const resolved = normalizeThemeSettings({
      nodeMerchantLinks: {
        "node-a": {
          url: " https://merchant.example.com ",
          iconUrl: " https://cdn.example.com/logo.png ",
        },
        "node-b": { url: "", iconUrl: " https://cdn.example.com/future.png " },
        "node-domain": { url: " merchant.example.com ", iconUrl: "" },
        "node-port": {
          url: " example.com:8443/shop ",
          iconUrl: " images/shop.svg ",
        },
        "node-unsafe": { url: "javascript:alert(1)", iconUrl: "data:text/html,1" },
        "node-empty": { url: " ", iconUrl: " " },
      },
    });

    expect(resolved.nodeMerchantLinks).toEqual({
      "node-a": {
        url: "https://merchant.example.com",
        iconUrl: "https://cdn.example.com/logo.png",
      },
      "node-b": {
        url: "",
        iconUrl: "https://cdn.example.com/future.png",
      },
      "node-domain": {
        url: "https://merchant.example.com",
        iconUrl: "",
      },
      "node-port": {
        url: "https://example.com:8443/shop",
        iconUrl: "images/shop.svg",
      },
    });
    expect(normalizeThemeSettings({}).nodeMerchantLinks).toEqual({});
  });

  it("keeps fake ping off unless explicitly enabled", () => {
    expect(normalizeThemeSettings({}).fakePingForUnbound).toBe(false);
    expect(normalizeThemeSettings({ fakePingForUnbound: true }).fakePingForUnbound).toBe(true);
    expect(
      normalizeThemeSettings({ fakePingForUnbound: "yes" } as never).fakePingForUnbound,
    ).toBe(false);
  });

  it("hides the admin entry only from logged-out visitors when explicitly enabled", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.hideAdminEntryWhenLoggedOut).toBe(false);
    expect(shouldShowAdminEntry(defaults, false)).toBe(true);

    const visitorHidden = normalizeThemeSettings({
      hideAdminEntryWhenLoggedOut: true,
    });
    expect(shouldShowAdminEntry(visitorHidden, false)).toBe(false);
    expect(shouldShowAdminEntry(visitorHidden, true)).toBe(true);
  });

  it("can hide costs from guests without affecting logged-in administrators", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.showCostsToGuests).toBe(true);
    expect(canViewCosts({ ...defaults, isReady: true, isError: false }, false)).toBe(true);

    const privateCosts = normalizeThemeSettings({ showCostsToGuests: false });
    expect(canViewCosts({ ...privateCosts, isReady: true, isError: false }, false)).toBe(false);
    expect(canViewCosts({ ...privateCosts, isReady: true, isError: false }, true)).toBe(true);
  });

  it("keeps costs hidden when public settings are unavailable", () => {
    const defaults = normalizeThemeSettings({});
    expect(canViewCosts({ ...defaults, isReady: false, isError: false }, false)).toBe(false);
    expect(canViewCosts({ ...defaults, isReady: true, isError: true }, false)).toBe(false);
    expect(canViewCosts({ ...defaults, isReady: true, isError: true }, true)).toBe(false);
  });

  it("parses hiddenNodes from a delimited string and dedupes", () => {
    expect(normalizeThemeSettings({}).hiddenNodes).toEqual([]);
    expect(
      normalizeThemeSettings({ hiddenNodes: "节点A, 节点A\nuuid-1；节点B" } as never).hiddenNodes,
    ).toEqual(["节点A", "uuid-1", "节点B"]);
  });

  it("keeps desktop map background disabled unless explicitly true", () => {
    expect(normalizeThemeSettings({}).enableMapBackground).toBe(false);
    expect(normalizeThemeSettings({ enableMapBackground: true }).enableMapBackground).toBe(true);
    expect(
      normalizeThemeSettings({ enableMapBackground: "true" } as never).enableMapBackground,
    ).toBe(false);
  });
});

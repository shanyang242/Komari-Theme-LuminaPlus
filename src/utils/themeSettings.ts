import type { ThemeSettings } from "@/types/komari";
import {
  DEFAULT_BACKGROUND_ALIGNMENT,
  DEFAULT_SURFACE_OPACITY,
  normalizeBackgroundAlignment,
  normalizeBackgroundUrl,
  normalizeSurfaceOpacity,
} from "@/utils/background";
import {
  DEFAULT_COST_RATE_API_URL,
  normalizeCostIgnoredNodes,
  normalizeCostPremiums,
  normalizeCostRateApiUrl,
  type CostPremiumEntry,
} from "@/utils/cost";
import { normalizeNodeIdentityList } from "@/utils/nodeIdentity";
import {
  normalizeHomepageMultiPingNodeTaskIds,
  normalizeHomepageMultiPingTaskIds,
  normalizeHomepagePingNodeTaskIds,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingNodeTaskIds,
} from "@/utils/pingTasks";
import {
  normalizeNodeMerchantLinks,
  type NodeMerchantLinks,
} from "@/utils/merchantLinks";

export type Appearance = "system" | "light" | "dark";
export type NodeViewMode = "large" | "compact";

export interface ResolvedThemeSettings {
  defaultAppearance: Appearance;
  desktopNodeViewMode: NodeViewMode;
  mobileNodeViewMode: NodeViewMode;
  hideAdminEntryWhenLoggedOut: boolean;
  showPingChart: boolean;
  homepagePingNodeTaskIds: HomepagePingNodeTaskIds;
  enableHomepageMultiPing: boolean;
  homepageMultiPingTaskIds: number[];
  homepageMultiPingNodeTaskIds: HomepageMultiPingNodeTaskIds;
  nodeMerchantLinks: NodeMerchantLinks;
  fakePingForUnbound: boolean;
  showHomeOverview: boolean;
  showGroupTabs: boolean;
  showRegionBar: boolean;
  showCardGroup: boolean;
  showCostsToGuests: boolean;
  showCostSummary: boolean;
  compactShowTrafficTotal: boolean;
  compactShowBilling: boolean;
  compactShowUptime: boolean;
  hiddenNodes: string[];
  costIgnoredNodes: string[];
  costPremiums: Record<string, CostPremiumEntry>;
  costRateApiUrl: string;
  enableBackgroundImage: boolean;
  enableMapBackground: boolean;
  backgroundImage: string;
  backgroundImageMobile: string;
  backgroundAlignment: string;
  surfaceOpacity: number;
}

export const DEFAULT_THEME_SETTINGS: ResolvedThemeSettings = {
  defaultAppearance: "system",
  desktopNodeViewMode: "large",
  mobileNodeViewMode: "compact",
  hideAdminEntryWhenLoggedOut: false,
  showPingChart: true,
  homepagePingNodeTaskIds: {},
  enableHomepageMultiPing: false,
  homepageMultiPingTaskIds: [],
  homepageMultiPingNodeTaskIds: {},
  nodeMerchantLinks: {},
  fakePingForUnbound: false,
  showHomeOverview: true,
  showGroupTabs: true,
  showRegionBar: true,
  showCardGroup: true,
  showCostsToGuests: true,
  showCostSummary: true,
  compactShowTrafficTotal: true,
  compactShowBilling: true,
  compactShowUptime: true,
  hiddenNodes: [],
  costIgnoredNodes: [],
  costPremiums: {},
  costRateApiUrl: DEFAULT_COST_RATE_API_URL,
  enableBackgroundImage: true,
  enableMapBackground: false,
  backgroundImage: "",
  backgroundImageMobile: "",
  backgroundAlignment: DEFAULT_BACKGROUND_ALIGNMENT,
  surfaceOpacity: DEFAULT_SURFACE_OPACITY,
};

export function isAppearance(value: unknown): value is Appearance {
  return value === "system" || value === "light" || value === "dark";
}

function normalizeAppearance(
  value: unknown,
  fallback: Appearance = DEFAULT_THEME_SETTINGS.defaultAppearance,
): Appearance {
  return isAppearance(value) ? value : fallback;
}

export function isNodeViewMode(value: unknown): value is NodeViewMode {
  return value === "large" || value === "compact";
}

function normalizeNodeViewMode(
  value: unknown,
  fallback: NodeViewMode,
): NodeViewMode {
  return isNodeViewMode(value) ? value : fallback;
}

function enabledUnlessFalse(value: unknown) {
  return value !== false;
}

export function shouldShowAdminEntry(
  settings: Pick<ResolvedThemeSettings, "hideAdminEntryWhenLoggedOut">,
  loggedIn: boolean,
) {
  return loggedIn || !settings.hideAdminEntryWhenLoggedOut;
}

export function canViewCosts(
  settings: Pick<ResolvedThemeSettings, "showCostsToGuests"> & {
    isReady: boolean;
    isError: boolean;
  },
  loggedIn: boolean,
) {
  // 配置未就绪或失败时默认隐藏费用
  return settings.isReady && !settings.isError && (loggedIn || settings.showCostsToGuests);
}

export function normalizeThemeSettings(
  settings: (ThemeSettings & Record<string, unknown>) | null | undefined,
): ResolvedThemeSettings {
  return {
    defaultAppearance: normalizeAppearance(settings?.defaultAppearance),
    desktopNodeViewMode: normalizeNodeViewMode(
      settings?.desktopNodeViewMode,
      DEFAULT_THEME_SETTINGS.desktopNodeViewMode,
    ),
    mobileNodeViewMode: normalizeNodeViewMode(
      settings?.mobileNodeViewMode,
      DEFAULT_THEME_SETTINGS.mobileNodeViewMode,
    ),
    hideAdminEntryWhenLoggedOut:
      settings?.hideAdminEntryWhenLoggedOut === true,
    showPingChart: enabledUnlessFalse(settings?.showPingChart),
    homepagePingNodeTaskIds: normalizeHomepagePingNodeTaskIds(
      settings?.homepagePingNodeTaskIds,
    ),
    enableHomepageMultiPing: settings?.enableHomepageMultiPing === true,
    homepageMultiPingTaskIds: normalizeHomepageMultiPingTaskIds(
      settings?.homepageMultiPingTaskIds,
    ),
    homepageMultiPingNodeTaskIds: normalizeHomepageMultiPingNodeTaskIds(
      settings?.homepageMultiPingNodeTaskIds,
    ),
    nodeMerchantLinks: normalizeNodeMerchantLinks(settings?.nodeMerchantLinks),
    fakePingForUnbound: settings?.fakePingForUnbound === true,
    showHomeOverview: enabledUnlessFalse(settings?.showHomeOverview),
    showGroupTabs: enabledUnlessFalse(settings?.showGroupTabs),
    showRegionBar: enabledUnlessFalse(settings?.showRegionBar),
    showCardGroup: enabledUnlessFalse(settings?.showCardGroup),
    showCostsToGuests: enabledUnlessFalse(settings?.showCostsToGuests),
    showCostSummary: enabledUnlessFalse(settings?.showCostSummary),
    compactShowTrafficTotal: enabledUnlessFalse(settings?.compactShowTrafficTotal),
    compactShowBilling: enabledUnlessFalse(settings?.compactShowBilling),
    compactShowUptime: enabledUnlessFalse(settings?.compactShowUptime),
    hiddenNodes: normalizeNodeIdentityList(settings?.hiddenNodes),
    costIgnoredNodes: normalizeCostIgnoredNodes(settings?.costIgnoredNodes),
    costPremiums: normalizeCostPremiums(settings?.costPremiums),
    costRateApiUrl: normalizeCostRateApiUrl(settings?.costRateApiUrl),
    enableBackgroundImage: enabledUnlessFalse(settings?.enableBackgroundImage),
    enableMapBackground: settings?.enableMapBackground === true,
    backgroundImage: normalizeBackgroundUrl(settings?.backgroundImage),
    backgroundImageMobile: normalizeBackgroundUrl(settings?.backgroundImageMobile),
    backgroundAlignment: normalizeBackgroundAlignment(settings?.backgroundAlignment),
    surfaceOpacity: normalizeSurfaceOpacity(settings?.surfaceOpacity),
  };
}

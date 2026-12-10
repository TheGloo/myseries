export { formatTitleId, parseTitleId, PUBLIC_TITLE_ID_PATTERN, type PublicTitleId } from "./ids.js";
export { registerCatalogRoutes } from "./routes.js";
export {
  CatalogService,
  CatalogUpstreamError,
  DEFAULT_TITLE_CACHE_TTL_HOURS,
  MAX_SEARCH_PAGE,
  TitleNotFoundError,
  type CatalogEpisode,
  type CatalogSearchItem,
  type CatalogSearchPage,
  type CatalogSeason,
  type CatalogServiceOptions,
  type CatalogSyncResult,
  type CatalogTitle,
  type CatalogWatchProviders,
} from "./service.js";

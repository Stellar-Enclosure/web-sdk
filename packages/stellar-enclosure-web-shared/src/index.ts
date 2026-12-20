// Theme
export { designTokens, injectTokens, type DesignTokens } from './theme/tokens'
export { AdminThemeProvider, type AdminThemeProviderProps } from './theme/ThemeProvider'

// API
export { createHttpClient, type HttpClient, type HttpClientConfig, type HttpRequestOptions, type ResourceRequestAuthority } from './api/httpClient'
export { ApiError, classifyApiError, type ErrorClassification } from './api/errors'

// Auth
export {
    createPublicOAuthClient,
    isPublicOAuthSilentFrame,
    relayPublicOAuthPopupCode,
    PublicOAuthError,
    type PublicOAuthClient,
    type PublicOAuthClientOptions,
    type PublicOAuthErrorCode,
    type PublicOAuthIdentity,
    type PublicOAuthLoginResult,
    type PublicOAuthRegistration,
} from './auth/gatewayAuthClient'
export { AuthRequestContext, type AuthRequestSnapshot } from './auth/authRequestContext'

// i18n
export { initI18n, I18nProvider, useT, changeLanguage, currentLanguage, type I18nInitOptions } from './i18n'
export {
  createPageI18nLoader,
  type PageI18nQuery,
  type PageI18nBundle,
  type PageI18nValues,
  type PageI18nResult,
  type PageI18nLoaderOptions,
  type PageI18nIdentity,
  type PageI18nLoadOptions,
  type PageI18nLoader,
} from './i18n/pageI18n'
export { clearPageI18nSessionCache, type PageI18nSessionCacheScope } from './i18n/pageI18nSessionCache'
export {
  TIANSHU_LOCALE_STORAGE_KEY,
  TIANSHU_LOCALE_CHANGE_EVENT,
  normalizePlatformLocale,
  isEnglishLocale,
  readPlatformLocale,
  writePlatformLocale,
  clearTianshuRuntimeI18nCache,
  fetchTianshuRuntimeLocales,
  fetchTianshuRuntimePages,
  interpolateTianshuText,
  usePlatformLocale,
  useTianshuPageI18n,
  type TianshuLocaleDescriptor,
  type TianshuRuntimePagesPayload,
  type TianshuFallbackCatalog,
  type TianshuTranslateVars,
  type TianshuTranslateFn,
  type UseTianshuPageI18nOptions,
} from './i18n/tianshuI18nRuntime'

// Components
export { PageHeader, type PageHeaderProps } from './components/PageHeader'
export { PageState, type PageStateProps } from './components/PageState'
export { DashboardLoading, type DashboardLoadingProps } from './components/DashboardLoading'
export { AppErrorBoundary, type AppErrorBoundaryProps } from './components/AppErrorBoundary'
export { PageTemplate, type PageTemplateProps, type BreadcrumbItem } from './components/PageTemplate'
export {
  WorkspaceList,
  WorkspaceSearchBar,
  WorkspaceSearchField,
  DEFAULT_WORKSPACE_PAGE_SIZE,
  DEFAULT_WORKSPACE_PAGE_SIZE_OPTIONS,
  buildWorkspacePageItems,
  validatePureDateRange,
  type WorkspaceListProps,
  type WorkspaceListPagination,
  type WorkspaceListSearchConfig,
  type WorkspaceSearchFieldConfig,
  type WorkspaceSearchFieldProps,
  type PureDateValidationResult,
} from './components/WorkspaceList'
export {
  WorkspaceTable,
  WorkspaceEllipsisText,
  WorkspaceOverflowTags,
  WorkspaceActionBar,
  compareWorkspaceCellValues,
  clearWorkspaceTableScrollCache,
  type WorkspaceTableProps,
  type WorkspaceTableColumn,
  type WorkspaceColumnFilterOption,
  type WorkspaceEllipsisTextProps,
  type WorkspaceOverflowTagsProps,
  type WorkspaceOverflowTagItem,
  type WorkspaceActionBarProps,
} from './components/WorkspaceTable'
export {
  WORKSPACE_FILTER_OPERATORS,
  WORKSPACE_FIELD_TYPE_LABELS,
  evaluateWorkspaceColumnFilter,
  inferColumnFieldType,
  isWorkspaceFilterRuleActive,
  serializeFilterRule,
  deserializeFilterRule,
  type WorkspaceColumnFieldType,
  type WorkspaceColumnFilterRule,
  type WorkspaceFilterOperator,
  type WorkspaceFilterOpMeta,
  type TextFilterOp,
  type NumberFilterOp,
  type EnumFilterOp,
  type DatetimeFilterOp,
} from './components/columnFilterRules'
export {
  ListColumnSelector, ListColumnSettings, type ListColumnOption, type ListColumnSelection,
  type ListColumnLabels, type ListColumnSelectorProps, type ListColumnSettingsProps,
} from './components/ListColumnSettings'
export {
  ListTemplateSettings, type ListTemplateColumn, type ListTemplate, type ListTemplateView,
  type ListTemplateSave, type ListTemplateActions, type ListTemplateLabels, type ListTemplateSettingsProps,
} from './components/ListTemplateSettings'

// Layout
export { EnterpriseHeader, type EnterpriseHeaderProps } from './layout/EnterpriseHeader'
export { EnterpriseFooter, type EnterpriseFooterProps } from './layout/EnterpriseFooter'
export { EnterpriseLayout, type EnterpriseLayoutProps } from './layout/EnterpriseLayout'
export type {
  EnterpriseNavigationItem,
  EnterpriseUser,
  EnterpriseHeaderConfig,
  EnterpriseFooterConfig,
  EnterpriseLayoutConfig,
  EnterpriseLayoutLabels,
} from './layout/types'

// Hooks
export { usePermission } from './hooks/usePermission'
export { useFeatureQuery, type FeatureQueryDeps } from './hooks/useFeatureQuery'

// Permission declarations and pure evaluation (also available without React at /permissions).
export * from './permissions'

export { usePermissionSnapshot } from './permissions/usePermissionSnapshot'
export { PermissionGate, type PermissionGateProps } from './components/PermissionGate'
export {
  Can,
  PermissionContext,
  PermissionProvider,
  usePermissionContext,
  type CanProps,
  type PermissionContextValue,
  type PermissionProviderProps,
} from './components/Can'

// Workbench bridge
export {
  WORKBENCH_PROTOCOL_VERSION,
  WORKBENCH_MAX_PAGES,
  WORKBENCH_MAX_PATH_LENGTH,
  WORKBENCH_MAX_LABEL_LENGTH,
  bridgeOk,
  bridgeFail,
  isPositiveSafeInteger,
  isNonNegativeSafeInteger,
  validateRelativeRoutePath,
  normalizeRouteSearch,
  normalizeRouteTarget,
  validatePageDescriptor,
  validateAppCatalogUpdate,
  validatePresentation,
  validateLeaveCheck,
  validateRouteRequest,
  type WorkbenchProtocolVersion,
  type WorkbenchPlatformKey,
  type BridgeErrorCode,
  type BridgeResult,
  type AppCatalogStatus,
  type RouteTarget,
  type AppPageDescriptor,
  type AppCatalogUpdate,
  type Presentation,
  type LeaveReason,
  type LeaveCheck,
  type LeaveResult,
  type RouteRequest,
  type WorkbenchPort,
  type WorkbenchHost,
} from './workbench/contracts'
export {
  EmbeddedWorkbench,
  useEmbeddedWorkbench,
  useWorkbenchLeaveGuard,
  type EmbeddedWorkbenchProps,
  type EmbeddedWorkbenchContextValue,
  type LeaveGuardState,
} from './workbench/EmbeddedWorkbench'

// Agent Chat (Ant Design X shared presentational components)
export * from './agent-chat'

export { createAuthAdapter } from "./auth-adapter";
export { authLoginLimits, user as authUser } from "./schema/auth";
export { checkDatabase, createDatabase, isAuthUserDisabled, type AppDatabase } from "./client";
export { createKnowledgeBaseService, KnowledgeBaseError, type KnowledgeBaseService } from "./knowledge-base";
export { createCatalogService, CatalogError, type CatalogServiceApi } from "./catalog";
export { createTemplateService, TemplatesError, type TemplateServiceApi } from "./templates";
export { createEmailFavoritesService, EmailFavoritesError, type EmailFavoriteMetadata, type EmailFavoritesService } from "./email-favorites";
export {
  createSettingsTransferService,
  SettingsTransferExportError,
  type SettingsTransferService,
} from "./settings-transfer";
export { databaseSchema } from "./schema";

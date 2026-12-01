export * from "./auth";
export * from "./business";
export * from "./email";

import { account, authLoginLimits, session, user, verification } from "./auth";
import { emailFavoriteTopics, emailFavorites } from "./email";
import {
  aliases,
  auditEvents,
  contentRevisions,
  contentRevisionAliases,
  favorites,
  knowledgeTopics,
  paymentProfiles,
  properties,
  roomTypes,
  serviceCodes,
  serviceRateRevisions,
  signatures,
  templates,
} from "./business";

export const databaseSchema = {
  user,
  session,
  account,
  verification,
  authLoginLimits,
  properties,
  roomTypes,
  serviceCodes,
  knowledgeTopics,
  aliases,
  contentRevisions,
  contentRevisionAliases,
  serviceRateRevisions,
  templates,
  paymentProfiles,
  signatures,
  favorites,
  auditEvents,
  emailFavorites,
  emailFavoriteTopics,
};

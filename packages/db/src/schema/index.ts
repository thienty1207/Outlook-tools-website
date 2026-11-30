export * from "./auth";
export * from "./business";

import { account, authLoginLimits, session, user, verification } from "./auth";
import {
  aliases,
  auditEvents,
  contentRevisions,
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
  serviceRateRevisions,
  templates,
  paymentProfiles,
  signatures,
  favorites,
  auditEvents,
};

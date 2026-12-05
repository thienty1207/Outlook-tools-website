import { createHash } from "node:crypto";
import type { SQL } from "bun";
import {
  type SettingsImportPreview,
  type SettingsTransferCounts,
  type SettingsTransferPayload,
  settingsTransferPayloadSchema,
} from "@brt/contracts";
import { normalizeAlias } from "@brt/domain";

type QueryConnection = SQL | Awaited<ReturnType<SQL["reserve"]>>;

export interface SettingsTransferService {
  exportSnapshot(actorId: string): Promise<SettingsTransferPayload>;
  validateImport(payload: SettingsTransferPayload): Promise<SettingsImportPreview>;
  applyImport(payload: SettingsTransferPayload, actorId: string, confirmed: boolean): Promise<SettingsImportPreview & { batchId: string }>;
  listAudit(query: { limit: number }): Promise<Array<{
    id: string;
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string | null;
    revision: number | null;
    occurredAt: string;
    outcome: string;
    source: string;
  }>>;
}

type AliasRow = { locale: "vi" | "en"; normalized_alias: string; code: string };
type PropertyRow = { id: string; code: string; name: string; active: boolean };

export class SettingsTransferExportError extends Error {
  constructor(readonly code: "LIMIT_EXCEEDED") {
    super(code);
    this.name = "SettingsTransferExportError";
  }
}

const maxSettingsTransferBytes = 5 * 1024 * 1024;

const emptyCounts = (): SettingsTransferCounts => ({
  properties: 0,
  rooms: 0,
  services: 0,
  topics: 0,
  contentRevisions: 0,
  serviceRates: 0,
  templates: 0,
});

function countPayload(payload: SettingsTransferPayload): SettingsTransferCounts {
  return payload.properties.reduce((counts, property) => {
    counts.properties += 1;
    counts.rooms += property.rooms.length;
    counts.services += property.services.length;
    counts.topics += property.topics.length;
    counts.contentRevisions += property.contentRevisions.length;
    counts.serviceRates += property.serviceRates.length;
    counts.templates += property.templates.length;
    return counts;
  }, {
    ...emptyCounts(),
    templates: payload.globalTemplates.length,
  });
}

function previewIssue(
  path: string,
  code: SettingsImportPreview["issues"][number]["code"],
  message: string,
): SettingsImportPreview["issues"][number] {
  return { path, code, message };
}

function fingerprint(payload: SettingsTransferPayload): string {
  const stable = { ...payload, exportedAt: undefined };
  return createHash("sha256").update(JSON.stringify(stable)).digest("hex");
}

async function queryAliases(
  connection: QueryConnection,
  propertyId: string,
  target: "ROOM_TYPE" | "SERVICE_CODE" | "TOPIC",
): Promise<AliasRow[]> {
  if (target === "ROOM_TYPE") {
    return await connection`
      SELECT entry.locale, entry.normalized_alias, room.code
      FROM aliases AS entry
      INNER JOIN room_types AS room ON room.id = entry.room_type_id
      WHERE entry.property_id = ${propertyId}::uuid AND entry.target_type = 'ROOM_TYPE'
      ORDER BY room.code, entry.locale, entry.normalized_alias
    ` as AliasRow[];
  }
  if (target === "SERVICE_CODE") {
    return await connection`
      SELECT entry.locale, entry.normalized_alias, service.code
      FROM aliases AS entry
      INNER JOIN service_codes AS service ON service.id = entry.service_code_id
      WHERE entry.property_id = ${propertyId}::uuid AND entry.target_type = 'SERVICE_CODE'
      ORDER BY service.code, entry.locale, entry.normalized_alias
    ` as AliasRow[];
  }
  return await connection`
    SELECT entry.locale, entry.normalized_alias, topic.topic_key AS code
    FROM aliases AS entry
    INNER JOIN knowledge_topics AS topic ON topic.id = entry.topic_id
    WHERE entry.property_id = ${propertyId}::uuid AND entry.target_type = 'TOPIC'
    ORDER BY topic.topic_key, entry.locale, entry.normalized_alias
  ` as AliasRow[];
}

function aliasesForCode(rows: AliasRow[], code: string) {
  return rows.filter((row) => row.code === code).map((row) => ({ locale: row.locale, alias: row.normalized_alias }));
}

async function sameRevisionAliases(
  connection: QueryConnection,
  revisionId: string,
  aliasesByLocale: SettingsTransferPayload["properties"][number]["contentRevisions"][number]["aliasesByLocale"],
): Promise<boolean> {
  const rows = await connection`
    SELECT locale, normalized_aliases FROM content_revision_aliases
    WHERE content_revision_id = ${revisionId}::uuid ORDER BY locale
  ` as Array<{ locale: "vi" | "en"; normalized_aliases: string[] }>;
  const canonical = (values: string[]) => [...new Set(values.map(normalizeAlias))].sort();
  const current = rows.map(({ locale, normalized_aliases }) => [locale, canonical(normalized_aliases)] as const);
  const expected = aliasesByLocale
    .map(({ locale, aliases }) => [locale, canonical(aliases)] as const)
    .sort(([left], [right]) => left.localeCompare(right));
  return JSON.stringify(current) === JSON.stringify(expected);
}

async function readProperty(
  connection: QueryConnection,
  property: PropertyRow,
): Promise<SettingsTransferPayload["properties"][number]> {
  const [rooms, services, topics, revisions, rates, templates] = await Promise.all([
    connection`SELECT id::text AS id, code, display_name_vi, display_name_en, active FROM room_types WHERE property_id = ${property.id}::uuid ORDER BY code` as Promise<Array<{ id: string; code: string; display_name_vi: string; display_name_en: string; active: boolean }>>,
    connection`SELECT id::text AS id, code, label_vi, label_en, active FROM service_codes WHERE property_id = ${property.id}::uuid ORDER BY code` as Promise<Array<{ id: string; code: string; label_vi: string; label_en: string; active: boolean }>>,
    connection`SELECT id::text AS id, topic_key FROM knowledge_topics WHERE property_id = ${property.id}::uuid ORDER BY topic_key` as Promise<Array<{ id: string; topic_key: string }>>,
    connection`SELECT id::text AS id, topic_key, locale, label, content_type, body, conditions, effective_from::text AS effective_from, effective_to::text AS effective_to, revision FROM content_revisions WHERE property_id = ${property.id}::uuid AND status = 'APPROVED' ORDER BY topic_key, locale, revision` as Promise<Array<{ id: string; topic_key: string; locale: "vi" | "en"; label: string; content_type: "INFO" | "POLICY"; body: string; conditions: Record<string, unknown>; effective_from: string; effective_to: string | null; revision: number }>>,
    connection`SELECT service.code AS service_code, rate.id::text AS id, rate.amount_vnd::text AS amount_vnd, rate.unit, rate.included_text, rate.policy_reference, rate.effective_from::text AS effective_from, rate.effective_to::text AS effective_to, rate.revision FROM service_rate_revisions AS rate INNER JOIN service_codes AS service ON service.id = rate.service_code_id WHERE service.property_id = ${property.id}::uuid AND rate.status = 'APPROVED' ORDER BY service.code, rate.revision` as Promise<Array<{ service_code: string; id: string; amount_vnd: string; unit: "PER_NIGHT" | "PER_PERSON" | "PER_STAY"; included_text: string | null; policy_reference: string | null; effective_from: string; effective_to: string | null; revision: number }>>,
    connection`SELECT id::text AS id, kind, locale, variant, revision, subject_template, body_template, required_fields FROM templates WHERE property_id = ${property.id}::uuid AND status = 'APPROVED' ORDER BY kind, locale, variant NULLS FIRST, revision` as Promise<Array<{ id: string; kind: "EMAIL" | "CFM"; locale: "vi" | "en"; variant: "RESORT" | "VILLA" | null; revision: number; subject_template: string; body_template: string; required_fields: string[] }>>,
  ]);
  const [roomAliases, serviceAliases, topicAliases, contentAliases] = await Promise.all([
    queryAliases(connection, property.id, "ROOM_TYPE"),
    queryAliases(connection, property.id, "SERVICE_CODE"),
    queryAliases(connection, property.id, "TOPIC"),
    connection`SELECT revision.id::text AS id, entry.locale, entry.normalized_aliases FROM content_revision_aliases AS entry INNER JOIN content_revisions AS revision ON revision.id = entry.content_revision_id WHERE revision.property_id = ${property.id}::uuid ORDER BY revision.id, entry.locale` as Promise<Array<{ id: string; locale: "vi" | "en"; normalized_aliases: string[] }>>,
  ]);
  const contentAliasMap = new Map<string, Array<{ locale: "vi" | "en"; aliases: string[] }>>();
  for (const row of contentAliases) {
    const current = contentAliasMap.get(row.id) ?? [];
    current.push({ locale: row.locale, aliases: row.normalized_aliases });
    contentAliasMap.set(row.id, current);
  }

  return {
    sourceId: property.id,
    code: property.code,
    name: property.name,
    active: property.active,
    rooms: rooms.map((room) => ({
      sourceId: room.id,
      code: room.code,
      displayNameVi: room.display_name_vi,
      displayNameEn: room.display_name_en,
      active: room.active,
      aliases: aliasesForCode(roomAliases, room.code),
    })),
    services: services.map((service) => ({
      sourceId: service.id,
      code: service.code,
      labelVi: service.label_vi,
      labelEn: service.label_en,
      active: service.active,
      aliases: aliasesForCode(serviceAliases, service.code),
    })),
    topics: topics.map((topic) => ({
      sourceId: topic.id,
      topicKey: topic.topic_key,
      aliases: aliasesForCode(topicAliases, topic.topic_key),
    })),
    contentRevisions: revisions.map((revision) => ({
      sourceId: revision.id,
      topicKey: revision.topic_key,
      locale: revision.locale,
      label: revision.label,
      contentType: revision.content_type,
      body: revision.body,
      conditions: revision.conditions,
      effectiveFrom: revision.effective_from,
      effectiveTo: revision.effective_to,
      sourceRevision: revision.revision,
      aliasesByLocale: contentAliasMap.get(revision.id) ?? [],
    })),
    serviceRates: rates.map((rate) => ({
      sourceId: rate.id,
      serviceCode: rate.service_code,
      amountVnd: rate.amount_vnd,
      unit: rate.unit,
      includedText: rate.included_text,
      policyReference: rate.policy_reference,
      effectiveFrom: rate.effective_from,
      effectiveTo: rate.effective_to,
      sourceRevision: rate.revision,
    })),
    templates: templates.map((template) => ({
      sourceId: template.id,
      kind: template.kind,
      locale: template.locale,
      variant: template.variant,
      sourceRevision: template.revision,
      subjectTemplate: template.subject_template,
      bodyTemplate: template.body_template,
      requiredFields: template.required_fields as SettingsTransferPayload["globalTemplates"][number]["requiredFields"],
    })),
  };
}

function createIssueCollector() {
  const issues: SettingsImportPreview["issues"] = [];
  return {
    issues,
    add: (issue: SettingsImportPreview["issues"][number]) => {
      if (issues.length < 500) issues.push(issue);
    },
  };
}

async function validateAgainstDatabase(
  connection: QueryConnection,
  payload: SettingsTransferPayload,
): Promise<SettingsImportPreview> {
  const counts = countPayload(payload);
  const collector = createIssueCollector();
  for (const [propertyIndex, property] of payload.properties.entries()) {
    const path = `properties[${propertyIndex}]`;
    const [existing] = await connection`
      SELECT id::text AS id, code, name, active FROM properties WHERE code = ${property.code} LIMIT 1
    ` as PropertyRow[];
    const topicKeys = new Set(property.topics.map((topic) => topic.topicKey));
    const serviceCodes = new Set(property.services.map((service) => service.code));
    for (const [index, revision] of property.contentRevisions.entries()) {
      if (!topicKeys.has(revision.topicKey)) collector.add(previewIssue(`${path}.contentRevisions[${index}].topicKey`, "INVALID_REFERENCE", "Content revision references a topic not present in the import."));
    }
    for (const [index, rate] of property.serviceRates.entries()) {
      if (!serviceCodes.has(rate.serviceCode)) collector.add(previewIssue(`${path}.serviceRates[${index}].serviceCode`, "INVALID_REFERENCE", "Service rate references a service code not present in the import."));
    }
    if (!existing) continue;
    if (existing.name !== property.name || existing.active !== property.active) {
      collector.add(previewIssue(`${path}.code`, "CONFLICT", "Existing property data differs; import will not overwrite it."));
      continue;
    }
    const [rooms, services, topics] = await Promise.all([
      connection`SELECT code, display_name_vi, display_name_en, active FROM room_types WHERE property_id = ${existing.id}::uuid` as Promise<Array<{ code: string; display_name_vi: string; display_name_en: string; active: boolean }>>,
      connection`SELECT code, label_vi, label_en, active FROM service_codes WHERE property_id = ${existing.id}::uuid` as Promise<Array<{ code: string; label_vi: string; label_en: string; active: boolean }>>,
      connection`SELECT topic_key FROM knowledge_topics WHERE property_id = ${existing.id}::uuid` as Promise<Array<{ topic_key: string }>>,
    ]);
    const roomsByCode = new Map(rooms.map((row) => [row.code, row]));
    for (const room of property.rooms) {
      const current = roomsByCode.get(room.code);
      if (current && (current.display_name_vi !== room.displayNameVi || current.display_name_en !== room.displayNameEn || current.active !== room.active)) {
        collector.add(previewIssue(`${path}.rooms.${room.code}`, "CONFLICT", "Existing room data differs; import will not overwrite it."));
      }
    }
    const servicesByCode = new Map(services.map((row) => [row.code, row]));
    for (const service of property.services) {
      const current = servicesByCode.get(service.code);
      if (current && (current.label_vi !== service.labelVi || current.label_en !== service.labelEn || current.active !== service.active)) {
        collector.add(previewIssue(`${path}.services.${service.code}`, "CONFLICT", "Existing service data differs; import will not overwrite it."));
      }
    }
    const existingTopicKeys = new Set(topics.map((row) => row.topic_key));
    for (const revision of property.contentRevisions) {
      if (!topicKeys.has(revision.topicKey) && !existingTopicKeys.has(revision.topicKey)) continue;
      if (!topicKeys.has(revision.topicKey) && existingTopicKeys.has(revision.topicKey)) topicKeys.add(revision.topicKey);
    }
    const knownTopics = new Set([...existingTopicKeys, ...topicKeys]);
    for (const [index, revision] of property.contentRevisions.entries()) {
      if (!knownTopics.has(revision.topicKey)) collector.add(previewIssue(`${path}.contentRevisions[${index}].topicKey`, "INVALID_REFERENCE", "Content revision references a topic that does not exist."));
    }
    const knownServices = new Set([...servicesByCode.keys(), ...serviceCodes]);
    for (const [index, rate] of property.serviceRates.entries()) {
      if (!knownServices.has(rate.serviceCode)) collector.add(previewIssue(`${path}.serviceRates[${index}].serviceCode`, "INVALID_REFERENCE", "Service rate references a service that does not exist."));
    }
  }
  for (const [index, template] of payload.globalTemplates.entries()) {
    const [existing] = await connection`
      SELECT id::text AS id, subject_template, body_template, required_fields FROM templates
      WHERE property_id IS NULL AND kind = ${template.kind} AND locale = ${template.locale}
        AND variant IS NOT DISTINCT FROM ${template.variant} AND revision = ${template.sourceRevision}
      LIMIT 1
    ` as Array<{ id: string; subject_template: string; body_template: string; required_fields: string[] }>;
    if (existing && (
      existing.subject_template !== template.subjectTemplate
      || existing.body_template !== template.bodyTemplate
      || JSON.stringify(existing.required_fields) !== JSON.stringify(template.requiredFields)
    )) {
      collector.add(previewIssue(`globalTemplates[${index}]`, "CONFLICT", "Global template revision differs; import will not overwrite it."));
    }
  }
  return { valid: collector.issues.length === 0, counts, issues: collector.issues };
}

async function insertAlias(
  connection: QueryConnection,
  propertyId: string,
  targetType: "ROOM_TYPE" | "SERVICE_CODE" | "TOPIC",
  targetId: string,
  locale: "vi" | "en",
  value: string,
): Promise<void> {
  const normalized = normalizeAlias(value);
  let existing: Array<{ id: string }>;
  if (targetType === "ROOM_TYPE") {
    existing = await connection`SELECT id::text AS id FROM aliases WHERE property_id = ${propertyId}::uuid AND locale = ${locale} AND target_type = ${targetType} AND normalized_alias = ${normalized} AND room_type_id = ${targetId}::uuid LIMIT 1` as Array<{ id: string }>;
  } else if (targetType === "SERVICE_CODE") {
    existing = await connection`SELECT id::text AS id FROM aliases WHERE property_id = ${propertyId}::uuid AND locale = ${locale} AND target_type = ${targetType} AND normalized_alias = ${normalized} AND service_code_id = ${targetId}::uuid LIMIT 1` as Array<{ id: string }>;
  } else {
    existing = await connection`SELECT id::text AS id FROM aliases WHERE property_id = ${propertyId}::uuid AND locale = ${locale} AND target_type = ${targetType} AND normalized_alias = ${normalized} AND topic_id = ${targetId}::uuid LIMIT 1` as Array<{ id: string }>;
  }
  if (existing.length) return;
  if (targetType === "ROOM_TYPE") {
    await connection`INSERT INTO aliases (property_id, locale, target_type, room_type_id, normalized_alias) VALUES (${propertyId}::uuid, ${locale}, ${targetType}, ${targetId}::uuid, ${normalized})`;
  } else if (targetType === "SERVICE_CODE") {
    await connection`INSERT INTO aliases (property_id, locale, target_type, service_code_id, normalized_alias) VALUES (${propertyId}::uuid, ${locale}, ${targetType}, ${targetId}::uuid, ${normalized})`;
  } else {
    await connection`INSERT INTO aliases (property_id, locale, target_type, topic_id, normalized_alias) VALUES (${propertyId}::uuid, ${locale}, ${targetType}, ${targetId}::uuid, ${normalized})`;
  }
}

export function createSettingsTransferService(client: SQL): SettingsTransferService {
  return {
    async exportSnapshot(actorId) {
      const properties = await client`SELECT id::text AS id, code, name, active FROM properties ORDER BY code LIMIT 101` as PropertyRow[];
      if (properties.length > 100) throw new SettingsTransferExportError("LIMIT_EXCEEDED");
      const data = await Promise.all(properties.map((property) => readProperty(client, property)));
      const globalTemplates = await client`
        SELECT id::text AS id, kind, locale, variant, revision, subject_template, body_template, required_fields
        FROM templates WHERE property_id IS NULL AND status = 'APPROVED'
        ORDER BY kind, locale, variant NULLS FIRST, revision LIMIT 2001
      ` as Array<{ id: string; kind: "EMAIL" | "CFM"; locale: "vi" | "en"; variant: "RESORT" | "VILLA" | null; revision: number; subject_template: string; body_template: string; required_fields: string[] }>;
      const payload: SettingsTransferPayload = {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        properties: data,
        globalTemplates: globalTemplates.map((template) => ({
          sourceId: template.id,
          kind: template.kind,
          locale: template.locale,
          variant: template.variant,
          sourceRevision: template.revision,
          subjectTemplate: template.subject_template,
          bodyTemplate: template.body_template,
          requiredFields: template.required_fields as SettingsTransferPayload["globalTemplates"][number]["requiredFields"],
        })),
      };
      const parsed = settingsTransferPayloadSchema.safeParse(payload);
      if (!parsed.success || Buffer.byteLength(JSON.stringify(payload), "utf8") > maxSettingsTransferBytes) {
        throw new SettingsTransferExportError("LIMIT_EXCEEDED");
      }
      await client`
        INSERT INTO audit_events (actor_id, action, entity_type, entity_id, outcome, source, changed_fields)
        VALUES (${actorId}, 'SETTINGS_EXPORT', 'SETTINGS_TRANSFER', NULL, 'SUCCESS', 'ADMIN_UI', ARRAY[]::text[])
      `;
      return payload;
    },

    async validateImport(payload) {
      return validateAgainstDatabase(client, payload);
    },

    async applyImport(payload, actorId, confirmed) {
      if (!confirmed) {
        return {
          valid: false,
          counts: countPayload(payload),
          issues: [previewIssue("confirm", "INVALID_FIELD", "Explicit confirmation is required.")],
          batchId: "",
        };
      }
      const batchFingerprint = fingerprint(payload);
      const reserved = await client.reserve();
      try {
        await reserved.unsafe("BEGIN");
        const [existingBatch] = await reserved`
          SELECT id::text AS id FROM settings_import_batches WHERE fingerprint = ${batchFingerprint}
        ` as Array<{ id: string }>;
        if (existingBatch) {
          await reserved.unsafe("COMMIT");
          return {
            valid: true,
            counts: countPayload(payload),
            issues: [],
            duplicate: true,
            batchId: existingBatch.id,
          };
        }
        const preflight = await validateAgainstDatabase(reserved, payload);
        if (!preflight.valid) {
          await reserved.unsafe("ROLLBACK");
          return { ...preflight, batchId: "" };
        }
        const batchId = crypto.randomUUID();
        const batchRows = await reserved`
          INSERT INTO settings_import_batches (id, fingerprint, actor_id, counts)
          VALUES (${batchId}::uuid, ${batchFingerprint}, ${actorId}, jsonb_build_object(
            'properties', ${preflight.counts.properties}, 'rooms', ${preflight.counts.rooms},
            'services', ${preflight.counts.services}, 'topics', ${preflight.counts.topics},
            'contentRevisions', ${preflight.counts.contentRevisions}, 'serviceRates', ${preflight.counts.serviceRates},
            'templates', ${preflight.counts.templates}
          ))
          ON CONFLICT (fingerprint) DO NOTHING
          RETURNING id::text AS id
        ` as Array<{ id: string }>;
        if (!batchRows.length) {
          const [existingBatch] = await reserved`
            SELECT id::text AS id FROM settings_import_batches WHERE fingerprint = ${batchFingerprint}
          ` as Array<{ id: string }>;
          await reserved.unsafe("COMMIT");
          return { ...preflight, duplicate: true, batchId: existingBatch?.id ?? "" };
        }

        for (const property of payload.properties) {
          let [storedProperty] = await reserved`SELECT id::text AS id FROM properties WHERE code = ${property.code} LIMIT 1` as Array<{ id: string }>;
          if (!storedProperty) {
            [storedProperty] = await reserved`
              INSERT INTO properties (code, name, active) VALUES (${property.code}, ${property.name}, ${property.active})
              RETURNING id::text AS id
            ` as Array<{ id: string }>;
          }
          const propertyId = storedProperty.id;

          for (const room of property.rooms) {
            let [stored] = await reserved`SELECT id::text AS id FROM room_types WHERE property_id = ${propertyId}::uuid AND code = ${room.code} LIMIT 1` as Array<{ id: string }>;
            if (!stored) {
              [stored] = await reserved`
                INSERT INTO room_types (property_id, code, display_name_vi, display_name_en, active)
                VALUES (${propertyId}::uuid, ${room.code}, ${room.displayNameVi}, ${room.displayNameEn}, ${room.active})
                RETURNING id::text AS id
              ` as Array<{ id: string }>;
            }
            for (const alias of room.aliases) await insertAlias(reserved, propertyId, "ROOM_TYPE", stored.id, alias.locale, alias.alias);
          }

          const storedServices = new Map<string, string>();
          for (const service of property.services) {
            let [stored] = await reserved`SELECT id::text AS id FROM service_codes WHERE property_id = ${propertyId}::uuid AND code = ${service.code} LIMIT 1` as Array<{ id: string }>;
            if (!stored) {
              [stored] = await reserved`
                INSERT INTO service_codes (property_id, code, label_vi, label_en, active)
                VALUES (${propertyId}::uuid, ${service.code}, ${service.labelVi}, ${service.labelEn}, ${service.active})
                RETURNING id::text AS id
              ` as Array<{ id: string }>;
            }
            storedServices.set(service.code, stored.id);
            for (const alias of service.aliases) await insertAlias(reserved, propertyId, "SERVICE_CODE", stored.id, alias.locale, alias.alias);
          }

          const storedTopics = new Map<string, string>();
          for (const topic of property.topics) {
            let [stored] = await reserved`SELECT id::text AS id FROM knowledge_topics WHERE property_id = ${propertyId}::uuid AND topic_key = ${topic.topicKey} LIMIT 1` as Array<{ id: string }>;
            if (!stored) {
              [stored] = await reserved`
                INSERT INTO knowledge_topics (property_id, topic_key) VALUES (${propertyId}::uuid, ${topic.topicKey})
                RETURNING id::text AS id
              ` as Array<{ id: string }>;
            }
            storedTopics.set(topic.topicKey, stored.id);
            for (const alias of topic.aliases) await insertAlias(reserved, propertyId, "TOPIC", stored.id, alias.locale, alias.alias);
          }

          for (const revision of property.contentRevisions) {
            const topicId = storedTopics.get(revision.topicKey);
            if (!topicId) throw new Error("Validated import lost a topic reference.");
            const existing = await reserved`
              SELECT id::text AS id FROM content_revisions
              WHERE property_id = ${propertyId}::uuid AND topic_key = ${revision.topicKey} AND locale = ${revision.locale}
                AND label = ${revision.label} AND body = ${revision.body} AND conditions = ${JSON.stringify(revision.conditions)}::text::jsonb
                AND content_type = ${revision.contentType} AND effective_from = ${revision.effectiveFrom}::date
                AND effective_to IS NOT DISTINCT FROM ${revision.effectiveTo}::date AND status = 'APPROVED'
              LIMIT 1
            ` as Array<{ id: string }>;
            if (existing[0] && await sameRevisionAliases(reserved, existing[0].id, revision.aliasesByLocale)) continue;
            const [nextRevision] = await reserved`
              SELECT COALESCE(MAX(revision), 0)::int + 1 AS revision FROM content_revisions
              WHERE property_id = ${propertyId}::uuid AND topic_key = ${revision.topicKey} AND locale = ${revision.locale}
            ` as Array<{ revision: number }>;
            const [created] = await reserved`
              INSERT INTO content_revisions (property_id, topic_key, locale, label, content_type, body, conditions, effective_from, effective_to, status, revision)
              VALUES (${propertyId}::uuid, ${revision.topicKey}, ${revision.locale}, ${revision.label}, ${revision.contentType}, ${revision.body}, ${JSON.stringify(revision.conditions)}::text::jsonb, ${revision.effectiveFrom}::date, ${revision.effectiveTo}::date, 'DRAFT', ${nextRevision.revision})
              RETURNING id::text AS id
            ` as Array<{ id: string }>;
            for (const aliasSet of revision.aliasesByLocale) {
              await reserved`
                INSERT INTO content_revision_aliases (content_revision_id, locale, normalized_aliases)
                VALUES (${created.id}::uuid, ${aliasSet.locale}, ${aliasSet.aliases.map(normalizeAlias)}::text[])
              `;
            }
          }

          for (const rate of property.serviceRates) {
            const serviceId = storedServices.get(rate.serviceCode);
            if (!serviceId) throw new Error("Validated import lost a service reference.");
            const [existing] = await reserved`
              SELECT id::text AS id FROM service_rate_revisions
              WHERE service_code_id = ${serviceId}::uuid AND amount_vnd = ${rate.amountVnd}::bigint AND unit = ${rate.unit}
                AND included_text IS NOT DISTINCT FROM ${rate.includedText} AND policy_reference IS NOT DISTINCT FROM ${rate.policyReference}
                AND effective_from = ${rate.effectiveFrom}::date AND effective_to IS NOT DISTINCT FROM ${rate.effectiveTo}::date
                AND status = 'APPROVED' LIMIT 1
            ` as Array<{ id: string }>;
            if (existing) continue;
            const [nextRevision] = await reserved`
              SELECT COALESCE(MAX(revision), 0)::int + 1 AS revision FROM service_rate_revisions WHERE service_code_id = ${serviceId}::uuid
            ` as Array<{ revision: number }>;
            await reserved`
              INSERT INTO service_rate_revisions (service_code_id, amount_vnd, unit, included_text, policy_reference, effective_from, effective_to, status, revision)
              VALUES (${serviceId}::uuid, ${rate.amountVnd}::bigint, ${rate.unit}, ${rate.includedText}, ${rate.policyReference}, ${rate.effectiveFrom}::date, ${rate.effectiveTo}::date, 'DRAFT', ${nextRevision.revision})
            `;
          }

          for (const template of property.templates) {
            const [existing] = await reserved`
              SELECT id::text AS id FROM templates WHERE property_id = ${propertyId}::uuid AND kind = ${template.kind}
                AND locale = ${template.locale} AND variant IS NOT DISTINCT FROM ${template.variant}
                AND subject_template = ${template.subjectTemplate} AND body_template = ${template.bodyTemplate}
                AND required_fields = ${JSON.stringify(template.requiredFields)}::text::jsonb AND status = 'APPROVED' LIMIT 1
            ` as Array<{ id: string }>;
            if (existing) continue;
            const [nextRevision] = await reserved`
              SELECT COALESCE(MAX(revision), 0)::int + 1 AS revision FROM templates WHERE property_id = ${propertyId}::uuid
                AND kind = ${template.kind} AND locale = ${template.locale} AND variant IS NOT DISTINCT FROM ${template.variant}
            ` as Array<{ revision: number }>;
            await reserved`
              INSERT INTO templates (property_id, kind, locale, variant, revision, status, subject_template, body_template, required_fields)
              VALUES (${propertyId}::uuid, ${template.kind}, ${template.locale}, ${template.variant}, ${nextRevision.revision}, 'DRAFT', ${template.subjectTemplate}, ${template.bodyTemplate}, ${JSON.stringify(template.requiredFields)}::text::jsonb)
            `;
          }
        }

        for (const template of payload.globalTemplates) {
          const [existing] = await reserved`
            SELECT id::text AS id FROM templates WHERE property_id IS NULL AND kind = ${template.kind}
              AND locale = ${template.locale} AND variant IS NOT DISTINCT FROM ${template.variant}
              AND subject_template = ${template.subjectTemplate} AND body_template = ${template.bodyTemplate}
              AND required_fields = ${JSON.stringify(template.requiredFields)}::text::jsonb AND status = 'APPROVED' LIMIT 1
          ` as Array<{ id: string }>;
          if (existing) continue;
          const [nextRevision] = await reserved`
            SELECT COALESCE(MAX(revision), 0)::int + 1 AS revision FROM templates WHERE property_id IS NULL
              AND kind = ${template.kind} AND locale = ${template.locale} AND variant IS NOT DISTINCT FROM ${template.variant}
          ` as Array<{ revision: number }>;
          await reserved`
            INSERT INTO templates (property_id, kind, locale, variant, revision, status, subject_template, body_template, required_fields)
            VALUES (NULL, ${template.kind}, ${template.locale}, ${template.variant}, ${nextRevision.revision}, 'DRAFT', ${template.subjectTemplate}, ${template.bodyTemplate}, ${JSON.stringify(template.requiredFields)}::text::jsonb)
          `;
        }

        await reserved`
          INSERT INTO audit_events (actor_id, action, entity_type, entity_id, outcome, source, changed_fields)
          VALUES (${actorId}, 'SETTINGS_IMPORT_APPLIED', 'SETTINGS_TRANSFER', ${batchId}, 'SUCCESS', 'ADMIN_UI', ARRAY[]::text[])
        `;
        await reserved.unsafe("COMMIT");
        return { ...preflight, duplicate: false, batchId };
      } catch (error) {
        try { await reserved.unsafe("ROLLBACK"); } catch { /* Preserve the transaction error. */ }
        throw error;
      } finally {
        await reserved.release();
      }
    },

    async listAudit(query) {
      const rows = await client`
        SELECT id::text AS id, actor_id AS "actorId", action, entity_type AS "entityType",
          entity_id AS "entityId", revision, occurred_at AS "occurredAt", outcome, source
        FROM audit_events WHERE source = 'ADMIN_UI' AND action <> 'CFM_GENERATED'
        ORDER BY occurred_at DESC, id DESC LIMIT ${query.limit}
      ` as Array<{ id: string; actorId: string | null; action: string; entityType: string; entityId: string | null; revision: number | null; occurredAt: Date; outcome: string; source: string }>;
      return rows.map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() }));
    },
  };
}

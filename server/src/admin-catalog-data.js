import { readFile } from "node:fs/promises";
import { createContext, runInContext } from "node:vm";
import { pool } from "./db.js";
import { AuthError, isUuid, systemDemoEnabled } from "./auth-security.js";
import { academicTermId, roundEnd, vietnamMinute } from "./academic-data.js";
import { fileMetadata, readFileContent } from "./shared-files.js";
import { loadCatalog } from "../migrations/024-demo-catalog-workspaces.js";
import proposalConfiguration from "../../web/assets/js/services/proposal-service.js";

const status = { "cho-duyet": "pending", "da-duyet": "approved", "tu-choi": "rejected", "da-rut": "withdrawn" };
const types = { "do-an-mon-hoc": "course", "do-an-tot-nghiep": "graduation", "khoa-luan": "thesis" };
const unknown = "Chưa có thông tin";
const milestones = info => [
  info.startsAt ?? info.outline?.startDate,
  info.progressReportDate ?? info.outline?.progressReportDate,
  info.finalReportDate ?? info.outline?.finalReportDate,
].map(value => typeof value === "string" && value.includes("T") && Number.isFinite(Date.parse(value)) ?
  vietnamMinute(value) : value);

let catalogReferences;
async function readCatalogReferences() {
  const data = systemDemoEnabled ? await loadCatalog() : {};
  const context = createContext({ IE104: { data } });
  context.window = context;
  for (const path of ["shared/topic-identity.js", "services/lecturer-topic-service.js"]) {
    const url = new URL("../../web/assets/js/" + path, import.meta.url);
    runInContext(await readFile(url, "utf8"), context, { filename: url.pathname });
  }
  const { isListedInCreatedTab, supervisedParticipants } = context.IE104.services.lecturerTopics;
  return {
    supervisedParticipants,
    projects: new Map((data.myTopics ?? []).map(topic => [topic.id, topic])),
    topics: (data.lecturerTopics ?? []).filter(topic => topic.kind === "created" &&
      Object.values(types).includes(topic.topicType) && isListedInCreatedTab(topic)),
  };
}

function topicStatus(stored, starts, ends, now) {
  if (stored !== "open" || ends <= now) return "closed";
  return starts > now ? "upcoming" : "open";
}

export async function readAdminCatalog() {
  const mode = [systemDemoEnabled];
  const [projects, proposals, registrations, topics, references] = await Promise.all([
    pool.query(`
      SELECT * FROM public.ie104_admin_catalog_projects
      WHERE is_demo = $1 ORDER BY created_at DESC, id
    `, mode),
    pool.query(`
      SELECT p.*, ${fileMetadata("f")} AS attachment
      FROM public.ie104_admin_catalog_proposals p
      LEFT JOIN public.files f ON f.id = p.attachment_file_id
      WHERE p.is_demo = $1 ORDER BY p.created_at DESC, p.id
    `, mode),
    pool.query(`
      SELECT * FROM public.ie104_admin_catalog_registrations
      WHERE is_demo = $1 ORDER BY created_at DESC, id
    `, mode),
    pool.query(`
      SELECT * FROM public.ie104_admin_catalog_topics
      WHERE is_demo = $1 ORDER BY code
    `, mode),
    catalogReferences ??= readCatalogReferences(),
  ]);
  const now = Date.now();
  const topicRows = topics.rows.map(row => {
    const starts = row.starts_at?.getTime() ?? Date.parse(row.content.registration?.opensAt);
    const ends = row.ends_at ? roundEnd(row).getTime() : row.deadline.getTime();
    return {
      id: row.code, name: row.title, lecturer: row.content.supervisor?.name ?? row.lecturer ?? unknown,
      type: row.content.topicType, term: academicTermId(row.content.academicYear, row.content.semester),
      roundId: row.registration_round_id, manuallyClosed: row.status !== "open",
      status: topicStatus(row.status, starts, ends, now),
      course: row.content.courseLabel, dates: milestones(row.content),
    };
  });
  if (references.topics.length) {
    const databaseIds = new Set(topics.rows.flatMap(row => [row.code, row.content.legacyCatalogId]));
    for (const topic of references.topics) {
      const code = topic.displayId || topic.id;
      if (databaseIds.has(topic.id) || databaseIds.has(code)) continue;
      topicRows.push({
        id: code, name: topic.title, lecturer: topic.supervisor?.name ?? unknown,
        type: topic.topicType, term: academicTermId(topic.academicYear, topic.semester),
        status: topicStatus(topic.status, Date.parse(topic.registration?.opensAt),
          Date.parse(topic.registration?.deadline), now),
        course: topic.courseLabel, dates: milestones(topic),
      });
    }
  }

  const publishedTopics = new Map(topicRows.map(topic => [topic.id, topic]));
  const projectsView = projects.rows.map(row => {
    const publication = publishedTopics.get(row.registered_topic_code);
    const sample = references.projects.get(row.demo_catalog_id);
    const info = row.topic_snapshot ?? row.content ?? { ...sample, ...row.demo_team_snapshot };
    const name = row.title ?? info.title ?? unknown;
    const groupName = row.group_name || info.groupName;
    const participants = references.supervisedParticipants({
      ...info, groupName, title: name, source: row.topic_code ? "approved-proposal" : info.source,
    }, row.members);
    return {
      id: row.topic_code ?? row.registered_topic_code ?? row.demo_catalog_id ?? row.id,
      code: sample?.displayId ?? row.topic_code ?? row.registered_topic_code,
      name,
      type: types[info.topicType] ?? info.topicType ?? types[row.type],
      lecturer: info.supervisor?.name ?? info.supervisorProfile?.name ?? info.lecturer ?? row.lecturer ?? unknown,
      course: info.courseLabel ?? proposalConfiguration.catalog.types[row.type]?.courses[row.course_id] ?? row.course_id,
      term: academicTermId(row.academic_year ?? info.academicYear, row.semester ?? info.semester),
      roundId: row.proposal_round_id ?? row.registration_round_id,
      status: row.status === "hoan-thanh" ? "completed" : "active",
      ...(publication && {
        registrationStatus: publication.status,
        manuallyClosed: publication.manuallyClosed,
      }),
      memberDetails: row.members, groupName, group: participants.isGroup ? participants.label : null,
      dates: milestones(info), completedOn: info.completedOn ?? info.completedAt,
      publishedOn: row.published_on,
    };
  });
  const requests = [
    ...proposals.rows.map(row => ({
      id: "DX-" + row.id, code: row.topic_code, name: row.title, type: "proposal", status: status[row.status],
      sender: row.sender ?? unknown, senderCode: row.sender_code, lecturer: row.lecturer ?? unknown,
      term: academicTermId(row.academic_year, row.semester), date: vietnamMinute(row.created_at), roundId: row.registration_round_id,
      message: row.content.description, reason: row.decision_reason, attachment: row.attachment,
      attachmentName: row.attachment?.name ?? row.content.attachmentName,
    })),
    ...registrations.rows.map(row => ({
      id: "DK-" + row.id, code: row.topic_code, name: row.topic_snapshot.title ?? row.title,
      type: "registration", status: "registered",
      sender: row.sender ?? unknown, senderCode: row.sender_code, lecturer: row.lecturer ?? unknown,
      term: academicTermId(row.topic_snapshot.academicYear, row.topic_snapshot.semester),
      date: vietnamMinute(row.created_at), topicId: row.topic_code, roundId: row.registration_round_id, message: row.message,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const projectIds = new Set(projectsView.map(project => project.id));
  const allTopics = [...projectsView, ...topicRows.filter(topic => !projectIds.has(topic.id))];
  const roundTopics = [...allTopics.filter(topic => topic.roundId)
    .map(topic => topic.registrationStatus ? { ...topic, status: topic.registrationStatus } : topic),
    ...requests.filter(request => request.type === "proposal" && request.roundId && !projectIds.has(request.code))];
  return { topics: allTopics, requests, roundTopics };
}

export async function readAdminProposalFile(id) {
  if (!isUuid(id)) throw new AuthError(404, "Không tìm thấy tệp.");
  const { rows: [row] } = await pool.query(
    "SELECT attachment_file_id FROM public.ie104_admin_catalog_proposals WHERE id = $1 AND is_demo = $2",
    [id, systemDemoEnabled]);
  if (!row?.attachment_file_id) throw new AuthError(404, "Không tìm thấy tệp.");
  return readFileContent(row.attachment_file_id);
}

import { PrismaService } from "../prisma/prisma.service";

type HiringOnboardingAnswers = {
  "hiring-required"?: {
    source?: string;
    stage?: string;
    syncMode?: string;
    csvLink?: string;
  };
};

type HiringCsvConfig = {
  csvLink: string;
  source: string;
  stage: HiringStage;
};

export type HiringStage = "applied" | "screening" | "interview" | "offer" | "hired" | "rejected";

export type HiringApplicantRecord = {
  source: string;
  externalId: string;
  fullName: string;
  email: string;
  stage: HiringStage;
};

const HIRING_STAGES = new Set<HiringStage>(["applied", "screening", "interview", "offer", "hired", "rejected"]);
const MAX_IMPORTED_ROWS = 100;

export async function syncHiringApplicantsFromConfiguredCsvLink(prisma: PrismaService, tenantId: string): Promise<number> {
  const configuredSource = await getConfiguredHiringCsvLink(prisma, tenantId);
  if (!configuredSource) {
    return 0;
  }

  const existingApplicantCount = await prisma.applicant.count({ where: { tenantId } });
  if (existingApplicantCount > 0) {
    return 0;
  }

  const applicants = await loadHiringApplicantsFromCsvLink(configuredSource.csvLink, {
    source: configuredSource.source,
    stage: configuredSource.stage,
  });

  if (applicants.length === 0) {
    return 0;
  }

  await persistHiringApplicants(prisma, tenantId, applicants);
  return applicants.length;
}

export async function getConfiguredHiringCsvLink(prisma: PrismaService, tenantId: string): Promise<HiringCsvConfig | null> {
  const session = await prisma.onboardingSession.findUnique({
    where: { tenantId },
    select: { answers: true },
  });

  const answers = session?.answers as HiringOnboardingAnswers | null | undefined;
  const hiringStep = answers?.["hiring-required"];

  if (!hiringStep || String(hiringStep.syncMode || "").toLowerCase() !== "csv-link") {
    return null;
  }

  const csvLink = String(hiringStep.csvLink || "").trim();
  if (!csvLink) {
    return null;
  }

  const source = String(hiringStep.source || "csv-link").trim() || "csv-link";
  const stage = normalizeHiringStage(String(hiringStep.stage || "applied"));

  return { csvLink, source, stage };
}

export async function loadHiringApplicantsFromCsvLink(
  csvLink: string,
  defaults: { source: string; stage: HiringStage },
): Promise<HiringApplicantRecord[]> {
  const response = await fetch(csvLink);
  if (!response.ok) {
    return [];
  }

  const csvText = await response.text();
  const applicants = parseHiringApplicantsFromCsv(csvText, defaults);
  return applicants.slice(0, MAX_IMPORTED_ROWS);
}

export async function persistHiringApplicants(prisma: PrismaService, tenantId: string, applicants: HiringApplicantRecord[]) {
  if (applicants.length === 0) {
    return;
  }

  const rows = applicants.map((applicant) => ({
    tenantId,
    ...applicant,
  }));

  const chunkSize = 100;
  for (let index = 0; index < rows.length; index += chunkSize) {
    const chunk = rows.slice(index, index + chunkSize);
    await prisma.applicant.createMany({
      data: chunk,
      skipDuplicates: true,
    });
  }
}

function normalizeHiringStage(stage: string): HiringStage {
  const normalized = stage.trim().toLowerCase();
  if (HIRING_STAGES.has(normalized as HiringStage)) {
    return normalized as HiringStage;
  }

  return "applied";
}

function parseHiringApplicantsFromCsv(
  csvText: string,
  defaults: { source: string; stage: HiringStage },
): HiringApplicantRecord[] {
  const rows = parseCsvRows(csvText).filter((row) => row.some((cell) => cell.trim().length > 0));
  if (rows.length === 0) {
    return [];
  }

  const firstRow = rows[0];
  const hasHeaders = detectHeaderRow(firstRow);
  const headerMap = hasHeaders ? buildHeaderMap(firstRow) : new Map<string, number>();
  const dataRows = hasHeaders ? rows.slice(1) : rows;
  const seenExternalIds = new Set<string>();

  const applicants: HiringApplicantRecord[] = [];

  for (let index = 0; index < dataRows.length; index += 1) {
    const row = dataRows[index];
    const externalId =
      readCell(row, headerMap, ["externalid", "jobid", "id", "applicantid", "candidateid"], 0).trim() ||
      `csv-row-${index + 1}`;

    if (seenExternalIds.has(externalId)) {
      continue;
    }

    seenExternalIds.add(externalId);

    const fullName =
      readCell(row, headerMap, ["fullname", "name", "candidate", "designation", "title"], 1).trim() ||
      `Applicant ${index + 1}`;

    const emailCell = readCell(row, headerMap, ["email", "candidateemail", "contactemail"], 2).trim().toLowerCase();
    const email = emailCell || `candidate-${sanitizeForEmail(externalId)}@import.local`;

    applicants.push({
      source: defaults.source,
      externalId,
      fullName,
      email,
      stage: defaults.stage,
    });
  }

  return applicants;
}

function detectHeaderRow(row: string[]): boolean {
  const normalized = row.map((value) => normalizeHeader(value));
  const knownHeaders = new Set([
    "jobid",
    "id",
    "externalid",
    "applicantid",
    "candidateid",
    "fullname",
    "name",
    "designation",
    "title",
    "email",
  ]);

  return normalized.some((name) => knownHeaders.has(name));
}

function normalizeHeader(value: string): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function buildHeaderMap(row: string[]): Map<string, number> {
  const map = new Map<string, number>();

  row.forEach((value, index) => {
    const normalized = normalizeHeader(value);
    if (normalized) {
      map.set(normalized, index);
    }
  });

  return map;
}

function readCell(row: string[], headerMap: Map<string, number>, names: string[], fallbackIndex: number): string {
  for (const name of names) {
    const index = headerMap.get(name);
    if (index !== undefined) {
      return String(row[index] || "");
    }
  }

  return String(row[fallbackIndex] || "");
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < csvText.length; index += 1) {
    const char = csvText[index];

    if (char === '"') {
      if (inQuotes && csvText[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(field);
      field = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && csvText[index + 1] === "\n") {
        index += 1;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }

    field += char;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function sanitizeForEmail(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return normalized || "applicant";
}

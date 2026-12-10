import { parse } from "csv-parse/sync";
import { HttpError } from "../../common/http-error.js";
import { createCandidateSchema, type CreateCandidateInput } from "./candidate.validation.js";

export type CandidateCsvField =
  | "name"
  | "email"
  | "phone"
  | "experience"
  | "currentCompany"
  | "noticePeriodDays"
  | "availabilityDate"
  | "skills";

export type CandidateImportError = {
  row: number;
  field: string;
  message: string;
};

export type ValidCandidateCsvRow = {
  row: number;
  candidate: CreateCandidateInput;
};

export type ParsedCandidateCsv = {
  totalRows: number;
  validRows: ValidCandidateCsvRow[];
  errors: CandidateImportError[];
};

const aliases: Record<string, CandidateCsvField> = {
  candidate_name: "name",
  name: "name",
  full_name: "name",
  email_address: "email",
  email: "email",
  phone_number: "phone",
  phone: "phone",
  experience_years: "experience",
  experience: "experience",
  current_company: "currentCompany",
  current_employer: "currentCompany",
  notice_period_days: "noticePeriodDays",
  notice_period: "noticePeriodDays",
  availability_date: "availabilityDate",
  skills: "skills",
};

function normalizeHeader(value: string) {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizePhone(value: string | undefined): string | null {
  if (!value) return null;
  if (!/^\+?[\d\s().-]+$/.test(value) || !/\d/.test(value)) return value;
  return value.replace(/[^\d+]/g, "");
}

function readOptionalNumber(
  value: string | undefined,
  field: string,
  row: number,
  errors: CandidateImportError[],
  integer: boolean,
): number | null {
  if (value === undefined) return null;
  const numberPattern = integer
    ? /^[+-]?\d+$/
    : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

  if (!numberPattern.test(value)) {
    errors.push({
      row,
      field,
      message: integer ? "Must be a whole number" : "Must be a valid number",
    });
    return null;
  }

  const number = Number(value);
  if (!Number.isFinite(number)) {
    errors.push({ row, field, message: "Must be a finite number" });
    return null;
  }
  return number;
}

function normalizeAvailabilityDate(value: string | undefined): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== value
    ? value
    : parsedDate.toISOString();
}

function fieldComparisonValue(field: CandidateCsvField, value: string) {
  if (field === "email") return value.toLowerCase();
  if (field === "phone") return normalizePhone(value) ?? "";
  return value;
}

export function parseCandidateCsv(buffer: Buffer): ParsedCandidateCsv {
  let records: string[][];
  try {
    records = parse(buffer.toString("utf8"), {
      bom: true,
      relax_column_count: true,
      skip_empty_lines: false,
      trim: true,
    }) as string[][];
  } catch {
    throw new HttpError(400, "INVALID_CSV", "The uploaded CSV could not be parsed");
  }

  if (records.length === 0 || records[0].length === 0) {
    throw new HttpError(400, "INVALID_CSV", "The uploaded CSV must include a header row");
  }

  const header = records[0].map(normalizeHeader);
  const mappedColumns = header.flatMap((column, index) => {
    const field = aliases[column];
    return field ? [{ index, field }] : [];
  });
  const availableFields = new Set(mappedColumns.map(({ field }) => field));
  const missingHeaders = (["name", "email"] as const).filter(
    (field) => !availableFields.has(field),
  );
  if (missingHeaders.length > 0) {
    throw new HttpError(
      400,
      "INVALID_CSV_HEADERS",
      "The CSV must include a candidate name and email column",
      { missingHeaders },
    );
  }

  const validRows: ValidCandidateCsvRow[] = [];
  const errors: CandidateImportError[] = [];

  records.slice(1).forEach((record, recordIndex) => {
    const rowNumber = recordIndex + 2;
    const rowErrors: CandidateImportError[] = [];

    if (record.length !== header.length) {
      rowErrors.push({
        row: rowNumber,
        field: "row",
        message: `Expected ${header.length} columns but found ${record.length}`,
      });
    }

    if (record.every((value) => value.trim() === "")) {
      rowErrors.push({ row: rowNumber, field: "row", message: "Row is empty" });
    }

    const fieldValues = new Map<CandidateCsvField, string[]>();
    for (const { index, field } of mappedColumns) {
      const value = (record[index] ?? "").trim();
      if (!value) continue;
      const values = fieldValues.get(field) ?? [];
      values.push(value);
      fieldValues.set(field, values);
    }

    const normalized = new Map<CandidateCsvField, string>();
    for (const [field, values] of fieldValues) {
      const distinctValues = new Set(values.map((value) => fieldComparisonValue(field, value)));
      if (distinctValues.size > 1) {
        rowErrors.push({
          row: rowNumber,
          field,
          message: "Multiple columns for this field contain conflicting values",
        });
      } else {
        normalized.set(field, values[0]);
      }
    }

    const experience = readOptionalNumber(
      normalized.get("experience"),
      "experience",
      rowNumber,
      rowErrors,
      false,
    );
    const noticePeriodDays = readOptionalNumber(
      normalized.get("noticePeriodDays"),
      "noticePeriodDays",
      rowNumber,
      rowErrors,
      true,
    );

    const skillsValue = normalized.get("skills");
    const candidate = createCandidateSchema.safeParse({
      name: normalized.get("name") ?? "",
      email: normalized.get("email") ?? "",
      phone: normalizePhone(normalized.get("phone")),
      skills: skillsValue ? skillsValue.split(/[;|]/).map((skill) => skill.trim()).filter(Boolean) : null,
      experience,
      currentCompany: normalized.get("currentCompany") ?? null,
      noticePeriodDays,
      availabilityDate: normalizeAvailabilityDate(normalized.get("availabilityDate")),
    });

    if (!candidate.success) {
      rowErrors.push(
        ...candidate.error.issues.map((issue) => ({
          row: rowNumber,
          field: issue.path.join(".") || "row",
          message: issue.message,
        })),
      );
      errors.push(...rowErrors);
      return;
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      return;
    }

    validRows.push({ row: rowNumber, candidate: candidate.data });
  });

  return { totalRows: records.length - 1, validRows, errors };
}

import path from "node:path";
import multer from "multer";
import { HttpError } from "../common/http-error.js";

const allowedTypes = new Map([
  [".pdf", new Set(["application/pdf"])],
  [".docx", new Set(["application/vnd.openxmlformats-officedocument.wordprocessingml.document"])],
  [".txt", new Set(["text/plain"])],
]);

export const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const mimeType = file.mimetype.split(";")[0].trim().toLowerCase();

    if (!allowedTypes.get(extension)?.has(mimeType)) {
      callback(
        new HttpError(
          400,
          "INVALID_FILE_TYPE",
          "Upload a PDF, DOCX, or TXT file with its matching content type",
        ),
      );
      return;
    }

    callback(null, true);
  },
});

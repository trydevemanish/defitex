import multer from "multer";
import { HttpError } from "../common/http-error.js";

export const candidateCsvUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!file.originalname.toLowerCase().endsWith(".csv")) {
      callback(new HttpError(400, "INVALID_FILE_TYPE", "Upload a .csv file"));
      return;
    }
    callback(null, true);
  },
});

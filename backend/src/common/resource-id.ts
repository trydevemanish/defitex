import { z } from "zod";

const resourceIdSchema = z.string().min(1).max(64);

export function parseResourceId(id: string) {
  return resourceIdSchema.parse(id);
}

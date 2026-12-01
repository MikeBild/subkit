import type { OpenAPIHono } from "@hono/zod-openapi";
import {
  activateSkillOperation,
  archiveSkillOperation,
  createSkillOperation,
  deleteSkillOperation,
  discoverMcpSkillsOperation,
  exportSkillPackage,
  fetchSkillResource,
  getSkillHistoryEntryOperation,
  getSkillOperation,
  importSkillPackage,
  listSkillHistoryOperation,
  listSkillResources,
  listSkillsOperation,
  previewSkillOperation,
  publishSkillOperation,
  restoreSkillOperation,
  reviewSkillOperation,
  reviseSkillOperation,
  toHonoRoute,
  updateSkillOperation,
} from "../../api/index.ts";
import type { AppEnv } from "../openapi.ts";

export function registerSkillRoutes(app: OpenAPIHono<AppEnv>): void {
  toHonoRoute(app, listSkillsOperation);
  toHonoRoute(app, createSkillOperation);
  toHonoRoute(app, importSkillPackage);
  toHonoRoute(app, discoverMcpSkillsOperation);
  toHonoRoute(app, exportSkillPackage);
  toHonoRoute(app, listSkillResources);
  toHonoRoute(app, fetchSkillResource);
  toHonoRoute(app, previewSkillOperation);
  toHonoRoute(app, reviseSkillOperation);
  toHonoRoute(app, reviewSkillOperation);
  toHonoRoute(app, publishSkillOperation);
  toHonoRoute(app, getSkillOperation);
  toHonoRoute(app, updateSkillOperation);
  toHonoRoute(app, deleteSkillOperation);
  toHonoRoute(app, activateSkillOperation);
  toHonoRoute(app, archiveSkillOperation);
  toHonoRoute(app, listSkillHistoryOperation);
  toHonoRoute(app, getSkillHistoryEntryOperation);
  toHonoRoute(app, restoreSkillOperation);
}

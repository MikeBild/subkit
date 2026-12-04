import { createOpenAI } from "@ai-sdk/openai";

export const createStubbedOpenAI: typeof createOpenAI = (options) => createOpenAI(options);

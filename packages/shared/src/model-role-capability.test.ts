import { expect, test } from "bun:test";
import { modelFitsRole } from "./model-role-capability.ts";

test("a chat model is refused for embeddings and transcription", () => {
  expect(modelFitsRole("embeddings", "anthropic", "claude-opus-5-5")).toBe(false);
  expect(modelFitsRole("transcription", "anthropic", "claude-opus-5-5")).toBe(false);
  expect(modelFitsRole("embeddings", "openai", "gpt-5")).toBe(false);
  expect(modelFitsRole("chat", "anthropic", "claude-opus-5-5")).toBe(true);
});

test("a special model is refused for the chat roles", () => {
  expect(modelFitsRole("chat", "openai", "text-embedding-3-small")).toBe(false);
  expect(modelFitsRole("judge", "openai", "whisper-1")).toBe(false);
});

test("named special models fit their role", () => {
  expect(modelFitsRole("embeddings", "openai", "text-embedding-3-small")).toBe(true);
  expect(modelFitsRole("transcription", "openai", "gpt-4o-mini-transcribe")).toBe(true);
  expect(modelFitsRole("embeddings", "gemini", "gemini-embedding-001")).toBe(true);
});

test("Gemini transcribes with its multimodal models", () => {
  expect(modelFitsRole("transcription", "gemini", "gemini-2.5-flash")).toBe(true);
  expect(modelFitsRole("embeddings", "gemini", "gemini-2.5-flash")).toBe(false);
});

test("deployments and custom servers keep names this check cannot know", () => {
  expect(modelFitsRole("embeddings", "openai_compatible", "bge-m3")).toBe(true);
  expect(modelFitsRole("embeddings", "openai_compatible", "shared-model")).toBe(true);
  expect(modelFitsRole("transcription", "azure", "speech-deployment")).toBe(true);
  expect(modelFitsRole("embeddings", "azure", "claude-opus-5-5")).toBe(false);
});

test("current chat families on a compatible server stay chat models", () => {
  for (const model of ["gpt-6.2-astra", "gpt-5.6-sol", "openai/gpt-6-luna"]) {
    expect(modelFitsRole("chat", "openai_compatible", model)).toBe(true);
    expect(modelFitsRole("embeddings", "openai_compatible", model)).toBe(false);
    expect(modelFitsRole("transcription", "openai_compatible", model)).toBe(false);
  }
});

import { describe, expect, test } from "bun:test";
import {
  browserSessionConfig,
  deviceMemory,
  GIB,
  memoryLabel,
  memoryProfileFor,
} from "./memory-profile.ts";

describe("memory profile", () => {
  test("8 GB or less picks the light profile, more keeps the standard one", () => {
    expect(memoryProfileFor(8 * GIB)).toBe("light");
    expect(memoryProfileFor(8 * GIB - 1)).toBe("light");
    expect(memoryProfileFor(8 * GIB + 1)).toBe("standard");
    expect(memoryProfileFor(16 * GIB)).toBe("standard");
  });

  test("an 8 GB computer that reports less because of reserved memory stays light", () => {
    expect(memoryProfileFor(7.6 * GIB)).toBe("light");
    expect(memoryProfileFor(4 * GIB)).toBe("light");
  });

  test("an unreadable total keeps the standard profile", () => {
    expect(memoryProfileFor(0)).toBe("standard");
    expect(memoryProfileFor(Number.NaN)).toBe("standard");
  });

  test("the light profile runs one browser session at a time", () => {
    expect(browserSessionConfig("light")).toEqual({ max_sessions: 1 });
    expect(browserSessionConfig("standard")).toEqual({});
  });

  test("names the total in whole gigabytes", () => {
    expect(deviceMemory(8 * GIB)).toEqual({ profile: "light", total_bytes: 8 * GIB });
    expect(memoryLabel(8 * GIB)).toBe("8 GB");
    expect(memoryLabel(15.9 * GIB)).toBe("16 GB");
  });
});

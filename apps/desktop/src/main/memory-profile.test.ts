import { describe, expect, test } from "bun:test";
import type { DeviceMemory } from "../shared/local/memory-profile.ts";
import { createDeviceMemorySource } from "./memory-profile.ts";

const GIB = 1024 ** 3;

describe("device memory source", () => {
  test("reads the total once, picks the profile and logs it once", () => {
    let reads = 0;
    const logged: DeviceMemory[] = [];
    const source = createDeviceMemorySource(
      () => {
        reads += 1;
        return 8 * GIB;
      },
      (memory) => logged.push(memory),
    );
    expect(source.current()).toEqual({ profile: "light", total_bytes: 8 * GIB });
    expect(source.current()).toEqual({ profile: "light", total_bytes: 8 * GIB });
    expect(reads).toBe(1);
    expect(logged).toEqual([{ profile: "light", total_bytes: 8 * GIB }]);
  });

  test("a computer with 16 GB keeps the standard profile", () => {
    const source = createDeviceMemorySource(
      () => 16 * GIB,
      () => {},
    );
    expect(source.current().profile).toBe("standard");
  });
});

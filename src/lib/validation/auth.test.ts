import { describe, expect, it } from "vitest";

import { signInSchema, signUpSchema } from "./auth";

describe("signInSchema", () => {
  it("accepts a valid email and passphrase", () => {
    expect(
      signInSchema.safeParse({ email: "a@b.com", password: "x".repeat(8) })
        .success,
    ).toBe(true);
  });

  it("rejects an invalid email", () => {
    expect(
      signInSchema.safeParse({ email: "not-an-email", password: "x".repeat(8) })
        .success,
    ).toBe(false);
  });

  it("rejects an empty passphrase", () => {
    expect(
      signInSchema.safeParse({ email: "a@b.com", password: "" }).success,
    ).toBe(false);
  });
});

describe("signUpSchema", () => {
  const valid = { name: "Pablo", email: "a@b.com", password: "x".repeat(8) };

  it("accepts valid sign-up data", () => {
    expect(signUpSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects a missing name", () => {
    expect(signUpSchema.safeParse({ ...valid, name: "  " }).success).toBe(false);
  });

  it("rejects a short passphrase (min 8)", () => {
    expect(signUpSchema.safeParse({ ...valid, password: "short" }).success).toBe(
      false,
    );
  });

  it("rejects a passphrase beyond bcrypt's 72-byte input", () => {
    expect(signUpSchema.safeParse({ ...valid, password: "x".repeat(73) }).success).toBe(
      false,
    );
  });

  it("rejects a passphrase whose byte length exceeds bcrypt's 72-byte input (S4 boundary)", () => {
    // 72 two-byte characters = 144 bytes; the limit must count bytes,
    // not UTF-16 code units.
    expect(
      signUpSchema.safeParse({ ...valid, password: "é".repeat(72) }).success,
    ).toBe(false);
  });

  it("accepts a passphrase of exactly 72 bytes (the boundary value itself)", () => {
    // 36 two-byte characters = 72 bytes: the acceptance side of the
    // byte boundary — bcrypt uses the whole input, nothing is truncated.
    expect(
      signUpSchema.safeParse({ ...valid, password: "é".repeat(36) }).success,
    ).toBe(true);
  });
});

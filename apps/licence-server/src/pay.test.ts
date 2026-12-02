import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hmacHex } from "./pay";

describe("online payments", () => {
  it("checks Razorpay signatures the way Razorpay makes them (HMAC-SHA256, hex)", async () => {
    const text = "order_ABC123|pay_XYZ789";
    const expected = createHmac("sha256", "secret-key").update(text).digest("hex");
    expect(await hmacHex("secret-key", text)).toBe(expected);
    expect(await hmacHex("other-key", text)).not.toBe(expected);
  });
});

import { describe, expect, it } from "vitest";
import { checkPublicUrl } from "./webText";

describe("checkPublicUrl", () => {
  it("accepts public pages and adds https", () => {
    expect(checkPublicUrl("github.com/trending").href).toBe("https://github.com/trending");
    expect(checkPublicUrl("http://example.com/a").protocol).toBe("http:");
  });

  it.each([
    "http://localhost:3000",
    "http://127.0.0.1/admin",
    "http://192.168.1.1",
    "http://10.0.0.5",
    "http://172.20.1.1",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/",
    "http://printer.local",
    "file:///etc/passwd",
    "javascript:alert(1)",
  ])("rejects %s", (url) => {
    expect(() => checkPublicUrl(url)).toThrow();
  });
});

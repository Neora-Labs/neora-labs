import { describe, expect, it } from "vitest";
import { getMessages } from "@/i18n/get-messages";
import { wrapTransactionalEmailHtml } from "@/lib/email-signature";

describe("public domain", () => {
  it.each(["es", "en", "pl"] as const)("points the %s canonical URL at the domain we own", (locale) => {
    const { site } = getMessages(locale);

    expect(new URL(site.url).hostname).toBe("neora-labs.com");
    expect(site.email.split("@")[1]).toBe("neora-labs.com");
  });

  it("links the email signature to the same domain", () => {
    const html = wrapTransactionalEmailHtml("Hola");

    expect(html).toContain('href="https://neora-labs.com"');
    expect(html).not.toContain("neoralabs.com");
  });
});

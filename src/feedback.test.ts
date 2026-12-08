import { describe, expect, it } from "vitest";
import { validateFeedback, type FeedbackEntry } from "./feedback.ts";

const entry = (over: Partial<FeedbackEntry> = {}): FeedbackEntry => ({
  area: "api",
  title: "waitForSubmission aborts on a transient 503",
  text: "What I tried, what happened, what I expected.",
  ...over,
});

describe("validateFeedback", () => {
  it("accepts a well-formed entry", () => {
    expect(validateFeedback(entry())).toEqual([]);
  });

  it("rejects an unknown area", () => {
    expect(validateFeedback(entry({ area: "billing" as FeedbackEntry["area"] }))).toContain(
      "area must be one of api, keys, markets, judging, rewards, docs, site, other",
    );
  });

  it("enforces the text and title limits", () => {
    expect(validateFeedback(entry({ text: "" }))).toContain("text must be 1 to 4000 characters");
    expect(validateFeedback(entry({ text: "x".repeat(4001) }))).toContain(
      "text must be 1 to 4000 characters",
    );
    expect(validateFeedback(entry({ title: "t".repeat(121) }))).toContain(
      "title must be one line of at most 120 characters",
    );
    expect(validateFeedback(entry({ title: "two\nlines" }))).toContain(
      "title must be one line of at most 120 characters",
    );
  });

  it("checks the submission id format", () => {
    expect(validateFeedback(entry({ submissionId: "bad id with spaces" }))).toContain(
      "submissionId must be 1 to 64 printable ASCII characters without spaces",
    );
  });
});

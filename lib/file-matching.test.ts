import { describe, expect, it } from "vitest";
import { matchRecipientFiles } from "./file-matching";

describe("matchRecipientFiles", () => {
  it("matches by phone number, whatever the formatting", () => {
    const recipients = [{ phone: "923001234567" }, { phone: "923007654321" }, { phone: "14155552671" }];
    const files = ["03001234567.pdf", "+92 300-765-4321.pdf", "(415) 555 2671.docx"];
    expect(matchRecipientFiles(recipients, files).matches).toEqual([
      { recipient: 0, file: 0 },
      { recipient: 1, file: 1 },
      { recipient: 2, file: 2 },
    ]);
  });

  it("matches by name, ignoring capitals, spaces and underscores", () => {
    const recipients = [
      { phone: "923001111111", name: "Ali Khan" },
      { phone: "923002222222", name: "Sara" },
    ];
    const result = matchRecipientFiles(recipients, ["ali_khan.PDF", "SARA.pdf", "notes.txt"]);
    expect(result.matches).toEqual([
      { recipient: 0, file: 0 },
      { recipient: 1, file: 1 },
    ]);
    expect(result.unusedFiles).toEqual([2]);
  });

  it("uses the CSV file column first", () => {
    const recipients = [{ phone: "923001111111", name: "Ali", file: "invoice-17.pdf" }];
    expect(matchRecipientFiles(recipients, ["Ali.pdf", "Invoice-17.pdf"]).matches).toEqual([{ recipient: 0, file: 1 }]);
    expect(matchRecipientFiles(recipients, ["Ali.pdf"]).matches[0]).toMatchObject({ problem: "missing" });
  });

  it("prefers the number over the name", () => {
    const recipients = [{ phone: "923001111111", name: "Ali" }];
    expect(matchRecipientFiles(recipients, ["Ali.pdf", "923001111111.pdf"]).matches).toEqual([{ recipient: 0, file: 1 }]);
  });

  it("never gives one file to two contacts", () => {
    const recipients = [
      { phone: "923001111111", name: "Ali" },
      { phone: "923002222222", name: "ali" },
    ];
    const { matches } = matchRecipientFiles(recipients, ["Ali.pdf"]);
    expect(matches.map((match) => "problem" in match && match.problem)).toEqual(["shared-file", "shared-file"]);
  });

  it("flags a contact that fits two files instead of guessing", () => {
    const recipients = [{ phone: "923001111111", name: "Ali" }];
    expect(matchRecipientFiles(recipients, ["Ali.pdf", "ali.docx"]).matches[0]).toMatchObject({
      problem: "several-files",
      files: [0, 1],
    });
  });

  it("does not match short or partial numbers", () => {
    const recipients = [{ phone: "923001234567" }];
    expect(matchRecipientFiles(recipients, ["4567.pdf", "1234567.pdf"]).matches[0]).toMatchObject({ problem: "missing" });
  });

  it("does not match a name to a file named after a number", () => {
    const recipients = [{ phone: "923001111111", name: "2024" }];
    expect(matchRecipientFiles(recipients, ["2024.pdf"]).matches[0]).toMatchObject({ problem: "missing" });
  });

  it("reports contacts without a file", () => {
    const recipients = [{ phone: "923001111111" }, { phone: "923002222222", name: "Sara" }];
    const result = matchRecipientFiles(recipients, ["923001111111.pdf"]);
    expect(result.matches[1]).toMatchObject({ recipient: 1, problem: "missing" });
  });
});

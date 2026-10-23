import { describe, expect, it } from "vitest";
import {
  commandInjectionRule,
  evalRule,
  hardcodedSecretRule,
  sqlInjectionRule,
} from "../src/rules/security.js";
import { addedFileDiff, runRule } from "./support.js";

const QUOTE = String.fromCharCode(34);
const join = (...parts: string[]): string => parts.join("");
const quote = (value: string): string => QUOTE + value + QUOTE;
const assign = (key: string, value: string): string => "const " + key + " = " + value + ";";

const PASSWORD = join("pass", "word");
const API_KEY = join("api", "key");

describe("hardcodedSecretRule", () => {
  it("flags a hardcoded password", () => {
    const line = assign(PASSWORD, quote(join("s3cr3t", "P@ss", "word123")));
    const diff = addedFileDiff("src/config.ts", [line]);
    expect(runRule(hardcodedSecretRule, diff)).toHaveLength(1);
  });

  it("flags a hardcoded api key", () => {
    const line = assign(API_KEY, quote(join("abcdef", "123456", "ghijkl")));
    const diff = addedFileDiff("src/api.ts", [line]);
    expect(runRule(hardcodedSecretRule, diff)).toHaveLength(1);
  });

  it("does not flag reading from the environment", () => {
    const line = assign(
      PASSWORD,
      join("process", ".env.", "DB_", "PASS", "WORD"),
    );
    const diff = addedFileDiff("src/config.ts", [line]);
    expect(runRule(hardcodedSecretRule, diff)).toHaveLength(0);
  });

  it("does not flag placeholders", () => {
    const line = assign(API_KEY, quote(join("your", "-api-key-here")));
    const diff = addedFileDiff("src/config.ts", [line]);
    expect(runRule(hardcodedSecretRule, diff)).toHaveLength(0);
  });

  it("flags an AWS access key", () => {
    const awsKey = ["A", "K", "I", "A", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "A", "B", "C", "D", "E", "F"].join("");
    const diff = addedFileDiff("src/aws.ts", [assign("key", quote(awsKey))]);
    expect(runRule(hardcodedSecretRule, diff)).toHaveLength(1);
  });
});

describe("evalRule", () => {
  it("flags eval", () => {
    const diff = addedFileDiff("src/run.ts", ['const result = eval("2 + 2");']);
    expect(runRule(evalRule, diff)).toHaveLength(1);
  });

  it("flags new Function", () => {
    const diff = addedFileDiff("src/run.ts", ['const fn = new Function("a", "return a;");']);
    expect(runRule(evalRule, diff)).toHaveLength(1);
  });

  it("does not flag normal code", () => {
    const diff = addedFileDiff("src/run.ts", ["const result = compute(2, 2);"]);
    expect(runRule(evalRule, diff)).toHaveLength(0);
  });
});

describe("commandInjectionRule", () => {
  it("flags exec with interpolation", () => {
    const line = "exec(`ls ${userDir}`);";
    const diff = addedFileDiff("src/shell.ts", [line]);
    expect(runRule(commandInjectionRule, diff)).toHaveLength(1);
  });

  it("does not flag execFile with an argument array", () => {
    const diff = addedFileDiff("src/shell.ts", ['execFile("ls", [userDir]);']);
    expect(runRule(commandInjectionRule, diff)).toHaveLength(0);
  });

  it("does not flag a constant command", () => {
    const diff = addedFileDiff("src/shell.ts", ['exec("ls -la");']);
    expect(runRule(commandInjectionRule, diff)).toHaveLength(0);
  });
});

describe("sqlInjectionRule", () => {
  it("flags interpolated SQL", () => {
    const line = "db.query(`SELECT * FROM users WHERE id = ${id}`);";
    const diff = addedFileDiff("src/db.ts", [line]);
    expect(runRule(sqlInjectionRule, diff)).toHaveLength(1);
  });

  it("does not flag parameterized SQL", () => {
    const diff = addedFileDiff("src/db.ts", ['db.query("SELECT * FROM users WHERE id = ?", [id]);']);
    expect(runRule(sqlInjectionRule, diff)).toHaveLength(0);
  });
});

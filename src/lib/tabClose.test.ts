import {describe, expect, it} from "vitest";
import {filterClosableTabPaths} from "./tabClose";

describe("filterClosableTabPaths: закреплённые вкладки при массовом закрытии (VSV-REQ-00016)", () => {
  const tabs = [
    {path: "/a.md", pinned: true},
    {path: "/b.md", pinned: false},
    {path: "/c.md"},
    {path: "/d.md", pinned: true},
  ];

  it("закреплённые пропускаются, остальные закрываются в исходном порядке", () => {
    expect(filterClosableTabPaths(tabs, ["/a.md", "/b.md", "/c.md", "/d.md"])).toEqual([
      "/b.md",
      "/c.md",
    ]);
  });

  it("«Закрыть другие» не трогает закреплённые даже если они в целях", () => {
    // цель — все, кроме /b.md; pinned /a.md и /d.md остаются
    expect(filterClosableTabPaths(tabs, ["/a.md", "/c.md", "/d.md"])).toEqual(["/c.md"]);
  });

  it("если все цели закреплены — закрывать нечего", () => {
    expect(filterClosableTabPaths(tabs, ["/a.md", "/d.md"])).toEqual([]);
  });

  it("пустой список целей даёт пустой результат", () => {
    expect(filterClosableTabPaths(tabs, [])).toEqual([]);
  });
});

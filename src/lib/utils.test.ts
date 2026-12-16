import {describe, expect, it, afterEach} from "vitest";
import {
  getExtension,
  getFileKind,
  getFileName,
  getMonacoLanguage,
  getParentDir,
  isMdYfmSwap,
  joinPath,
  normalizeMdExt,
  remapPath,
  replaceExtension,
} from "./utils";
import {
  getEffectiveTextExtensions,
  getEffectiveTextNames,
  resetTextFormatOverrides,
  setTextFormatOverrides,
} from "./textFormats";

describe("getExtension", () => {
  it("извлекает расширение в нижнем регистре", () => {
    expect(getExtension("C:/docs/Note.MD")).toBe("md");
    expect(getExtension("/home/user/file.YFM")).toBe("yfm");
  });

  it("возвращает пустую строку для файлов без расширения и dotfiles", () => {
    expect(getExtension("C:/docs/README")).toBe("");
    expect(getExtension(".gitignore")).toBe("");
  });
});

describe("getFileName", () => {
  it("извлекает имя файла из windows и posix путей", () => {
    expect(getFileName("C:\\docs\\a.md")).toBe("a.md");
    expect(getFileName("/home/user/b.md")).toBe("b.md");
  });
});

describe("getFileKind", () => {
  it("markdown-расширения -> markdown", () => {
    for (const p of ["a.md", "a.markdown", "a.yfm", "a.mdx"]) {
      expect(getFileKind(p)).toBe("markdown");
    }
  });

  it("текстовые расширения -> text", () => {
    for (const p of ["a.txt", "a.json", "a.py", "a.yaml", "a.rs", "a.csv"]) {
      expect(getFileKind(p)).toBe("text");
    }
  });

  it("офисные расширения -> office", () => {
    for (const p of ["a.docx", "a.xlsx", "a.pdf", "a.ppt", "a.rtf", "a.epub"]) {
      expect(getFileKind(p)).toBe("office");
    }
  });

  it("графические расширения -> image", () => {
    for (const p of ["a.png", "a.PNG", "photo.jpeg", "diagram.webp", "icon.svg", "pic.gif", "x.bmp", "y.ico"]) {
      expect(getFileKind(p)).toBe("image");
    }
  });

  it("письма -> email", () => {
    expect(getFileKind("letter.eml")).toBe("email");
    expect(getFileKind("C:/mail/Note.EML")).toBe("email");
  });

  it("html-документы -> html", () => {
    expect(getFileKind("letter.html")).toBe("html");
    expect(getFileKind("C:/docs/page.HTM")).toBe("html");
  });

  it("прочие -> unsupported", () => {
    expect(getFileKind("a.exe")).toBe("unsupported");
    expect(getFileKind("scan.tiff")).toBe("unsupported");
    expect(getFileKind("a.env")).toBe("unsupported");
  });

  it("новые встроенные текстовые расширения и имена (VSV-REQ-00013)", () => {
    for (const p of ["Makefile.mk", "config.toml", "app.ini", "run.cfg", "deploy.sh", "x.ps1", "y.bat", "z.cmd"]) {
      expect(getFileKind(p)).toBe("text");
    }
    for (const p of ["Makefile", "Dockerfile", "LICENSE", "README", "CHANGELOG", ".gitignore", ".gitattributes", ".editorconfig"]) {
      expect(getFileKind(p)).toBe("text");
      expect(getFileKind(`C:/repo/${p}`)).toBe("text");
    }
  });

  it(".env не открывается без явного добавления в конфиг", () => {
    expect(getFileKind(".env")).toBe("unsupported");
    expect(getFileKind("C:/repo/.env")).toBe("unsupported");
    expect(getFileKind(".env.local")).toBe("unsupported");
    expect(getFileKind("prod.env")).toBe("unsupported");
  });
});

describe("textFormats (конфигурируемые дополнения)", () => {
  afterEach(() => resetTextFormatOverrides());

  it("встроенный дефолт содержит mk/.gitignore и не содержит env/.env", () => {
    expect(getEffectiveTextExtensions()).toContain("mk");
    expect(getEffectiveTextExtensions()).not.toContain("env");
    expect(getEffectiveTextNames()).toContain(".gitignore");
    expect(getEffectiveTextNames()).not.toContain(".env");
  });

  it("конфиг дополняет встроенный дефолт, не заменяя его", () => {
    setTextFormatOverrides({extensions: [".XYZ", "mk", " "], names: [".ENV", "MyFile"]});
    expect(getEffectiveTextExtensions()).toContain("mk");
    expect(getEffectiveTextExtensions()).toContain("xyz");
    expect(getEffectiveTextNames()).toContain(".gitignore");
    expect(getEffectiveTextNames()).toContain("myfile");
    expect(getFileKind("a.xyz")).toBe("text");
    expect(getFileKind(".env")).toBe("text");
    expect(getFileKind("myfile")).toBe("text");
    expect(getFileKind(".env.local")).toBe("unsupported");
  });
});

describe("getMonacoLanguage", () => {
  it("html-расширения -> html", () => {
    expect(getMonacoLanguage("letter.html")).toBe("html");
    expect(getMonacoLanguage("page.htm")).toBe("html");
  });

  it("неизвестное расширение -> plaintext", () => {
    expect(getMonacoLanguage("file.unknownext")).toBe("plaintext");
  });
});

describe("normalizeMdExt", () => {
  it("markdown/mdx приводятся к md", () => {
    expect(normalizeMdExt("markdown")).toBe("md");
    expect(normalizeMdExt("mdx")).toBe("md");
    expect(normalizeMdExt("md")).toBe("md");
    expect(normalizeMdExt("yfm")).toBe("yfm");
  });
});

describe("isMdYfmSwap", () => {
  it("ловит смену md <-> yfm", () => {
    expect(isMdYfmSwap("md", "yfm")).toBe(true);
    expect(isMdYfmSwap("yfm", "markdown")).toBe(true);
  });

  it("не срабатывает при сохранении формата и на не-markdown парах", () => {
    expect(isMdYfmSwap("md", "markdown")).toBe(false);
    expect(isMdYfmSwap("md", "txt")).toBe(false);
    expect(isMdYfmSwap("txt", "json")).toBe(false);
  });
});

describe("replaceExtension", () => {
  it("меняет расширение в пути", () => {
    expect(replaceExtension("C:/docs/a.yfm", "md")).toBe("C:/docs/a.md");
  });

  it("добавляет расширение, если его не было", () => {
    expect(replaceExtension("C:/docs/a", "md")).toBe("C:/docs/a.md");
  });
});

describe("getParentDir", () => {
  it("возвращает каталог для windows и posix путей", () => {
    expect(getParentDir("C:\\docs\\a.md")).toBe("C:\\docs");
    expect(getParentDir("/home/user/b.md")).toBe("/home/user");
  });

  it("без разделителя возвращает путь как есть", () => {
    expect(getParentDir("a.md")).toBe("a.md");
  });
});

describe("joinPath", () => {
  it("склеивает каталог и имя с нужным разделителем", () => {
    expect(joinPath("C:\\docs", "a.md")).toBe("C:\\docs\\a.md");
    expect(joinPath("/home/user", "b.md")).toBe("/home/user/b.md");
  });

  it("не дублирует разделитель", () => {
    expect(joinPath("C:\\docs\\", "a.md")).toBe("C:\\docs\\a.md");
    expect(joinPath("/home/user/", "b.md")).toBe("/home/user/b.md");
  });
});

describe("remapPath", () => {
  it("переименование файла — только сам файл", () => {
    expect(remapPath("C:\\docs\\a.md", "C:\\docs\\a.md", "C:\\docs\\b.md")).toBe("C:\\docs\\b.md");
    expect(remapPath("C:\\docs\\other.md", "C:\\docs\\a.md", "C:\\docs\\b.md")).toBeNull();
  });

  it("переименование папки — пути внутри неё", () => {
    expect(remapPath("C:\\docs\\sub\\a.md", "C:\\docs\\sub", "C:\\docs\\renamed")).toBe("C:\\docs\\renamed\\a.md");
    expect(remapPath("C:\\docs\\x.md", "C:\\docs\\sub", "C:\\docs\\renamed")).toBeNull();
  });
});

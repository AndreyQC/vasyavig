import {create} from "zustand";
import {
  configPathsForWorkspace,
  createDefaultConfig,
  llmRuntimeRequest,
  parseConfig,
  resolveRuntimeModels,
  runtimeModelToConfigModel,
  serializeConfig,
  validateConfig,
  validateModelConfig,
  type AssistantSettings,
  type EditorSettings,
  type FilesSettings,
  type LlmRequestConfig,
  type RuntimeLlmModel,
  type TextFormatsSettings,
  type VasyavigConfig,
} from "../lib/agent/config";
import {setTextFormatOverrides} from "../lib/textFormats";

/**
 * Стор глобального конфига `config_<slug>.vasyavig.yaml` (VSV-REQ-00013,
 * ранее `vasyavig.yaml`): загрузка, модели, app-настройки, атомарная запись.
 *
 * - Файл лежит рядом с workspace-файлом; slug — env `VASYAVIG_CONFIG_SLUG`
 *   (дефолт `default`). Legacy `vasyavig.yaml/.yml` читается как fallback,
 *   запись всегда идёт в новый файл `config_<slug>.vasyavig.yaml`.
 * - Без файла — defaults в памяти, первый save создаёт файл.
 * - Невалидный/нечитаемый файл не перезаписывается: `writable=false`, UI
 *   показывает ошибку; последний валидный конфиг остаётся в памяти.
 * - `models` — runtime-адаптер DGT-схемы для текущего ассистента (до бэклога
 *   20261216_550_bkg).
 */

export type ConfigStatus = "idle" | "loading" | "ready" | "missing" | "error";

export interface SaveResult {
  ok: boolean;
  error?: string;
}

export interface ConfigIo {
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
  /** Slug из env `VASYAVIG_CONFIG_SLUG`; нет — `default`. */
  getSlug?: () => Promise<string> | string;
}

export interface AppSettingsPatch {
  editor?: Partial<EditorSettings>;
  files?: Partial<Omit<FilesSettings, "text">> & {text?: Partial<TextFormatsSettings>};
  assistant?: Partial<Omit<AssistantSettings, "context" | "writes" | "masking" | "audit">> & {
    context?: Partial<AssistantSettings["context"]>;
    writes?: Partial<AssistantSettings["writes"]>;
    masking?: Partial<AssistantSettings["masking"]>;
    audit?: Partial<AssistantSettings["audit"]>;
  };
}

export interface ConfigState {
  config: VasyavigConfig;
  /** Путь к основному конфигу `config_<slug>.vasyavig.yaml`; null — workspace не открыт. */
  configPath: string | null;
  /** Последний валидный/записанный текст — база для сохранения неизвестных ключей. */
  rawText: string | null;
  /** Стабильная копия моделей в runtime-форме для селекторов. */
  models: Record<string, RuntimeLlmModel>;
  /** Текущая модель = config.llm.defaultModel. */
  selectedModel: string;
  status: ConfigStatus;
  /** Можно ли писать файл: false при невалидном/нечитаемом конфиге. */
  writable: boolean;
  error: string | null;

  loadForWorkspace: (workspaceFilePath: string | null) => Promise<void>;
  reload: () => Promise<void>;
  setSelectedModel: (id: string) => Promise<SaveResult>;
  addModel: (id: string, model: RuntimeLlmModel) => Promise<SaveResult>;
  updateModel: (id: string, model: RuntimeLlmModel) => Promise<SaveResult>;
  removeModel: (id: string) => Promise<SaveResult>;
  updateRequest: (patch: Partial<LlmRequestConfig>) => Promise<SaveResult>;
  updateAppSettings: (patch: AppSettingsPatch) => Promise<SaveResult>;
  getSelectedModel: () => RuntimeLlmModel | null;
  clearError: () => void;
}

/** Windows/Linux сообщения «файла нет» из Rust `read_file` (os error 2/3). */
function isFileNotFound(error: unknown): boolean {
  const message = String(error).toLowerCase();
  return (
    /os error (2|3)\b/.test(message) ||
    message.includes("no such file") ||
    message.includes("cannot find the file") ||
    message.includes("не удается найти") ||
    message.includes("не может найти")
  );
}

function defaultIo(): ConfigIo {
  // Динамический импорт: модуль стора не тянет Tauri API в unit-тестах.
  return {
    readFile: async (path) => {
      const fs = await import("../hooks/useTauriFS");
      return fs.readFile(path);
    },
    writeFile: async (path, content) => {
      const fs = await import("../hooks/useTauriFS");
      return fs.writeFile(path, content);
    },
    getSlug: async () => {
      const fs = await import("../hooks/useTauriFS");
      return fs.configSlug();
    },
  };
}

function initialState(config: VasyavigConfig = createDefaultConfig()) {
  return {
    config,
    models: resolveRuntimeModels(config.llm),
    selectedModel: config.llm.defaultModel,
  };
}

function applyTextFormats(config: VasyavigConfig): void {
  setTextFormatOverrides(config.app.files.text);
}

/**
 * Фабрика стора с инъекцией файлового IO — для тестов и для приложения.
 * Счётчик загрузок защищает от гонки при быстром переключении workspace.
 */
export function createConfigStore(io: ConfigIo = defaultIo()) {
  let loadSeq = 0;
  let lastLoad: {
    primary: string;
    primaryCandidates: string[];
    legacyCandidates: string[];
  } | null = null;

  return create<ConfigState>((set, get) => {
    function applyMemory(next: VasyavigConfig): void {
      applyTextFormats(next);
      set({
        ...initialState(next),
        configPath: get().configPath,
        rawText: get().rawText,
      });
    }

    async function persist(next: VasyavigConfig): Promise<SaveResult> {
      try {
        validateConfig(next);
      } catch (e) {
        const error = String(e);
        set({error});
        return {ok: false, error};
      }

      const {configPath, rawText, writable} = get();
      if (!configPath) {
        // Workspace не открыт: выбор живёт только в памяти.
        applyMemory(next);
        const error = "Workspace не открыт: конфиг некуда сохранить";
        set({error});
        return {ok: false, error};
      }
      if (!writable) {
        const error = "Конфиг невалиден или недоступен: запись заблокирована";
        set({error});
        return {ok: false, error};
      }

      let text: string;
      try {
        text = serializeConfig(next, rawText);
      } catch (e) {
        const error = String(e);
        set({error});
        return {ok: false, error};
      }

      try {
        await io.writeFile(configPath, text);
      } catch (e) {
        // Спека §4: при ошибке записи выбор остаётся в памяти.
        applyMemory(next);
        const error = `Не удалось записать ${configPath}: ${String(e)}`;
        set({error});
        return {ok: false, error};
      }

      applyTextFormats(next);
      set({
        ...initialState(next),
        configPath,
        rawText: text,
        status: "ready",
        writable: true,
        error: null,
      });
      return {ok: true};
    }

    async function readCandidates(
      candidates: string[],
    ): Promise<{path: string; text: string} | null> {
      for (const path of candidates) {
        try {
          return {path, text: await io.readFile(path)};
        } catch (e) {
          if (isFileNotFound(e)) continue;
          throw e;
        }
      }
      return null;
    }

    async function load(
      primaryPath: string,
      primaryCandidates: string[],
      legacyCandidates: string[],
    ): Promise<void> {
      const seq = ++loadSeq;
      const sameWorkspace = get().configPath === primaryPath;
      set({status: "loading", configPath: primaryPath, error: null});

      let found: {path: string; text: string} | null;
      try {
        found = await readCandidates(primaryCandidates);
        if (!found) found = await readCandidates(legacyCandidates);
      } catch (e) {
        if (seq !== loadSeq) return;
        const config = sameWorkspace ? get().config : createDefaultConfig();
        if (!sameWorkspace) applyTextFormats(config);
        const error = `Не удалось прочитать ${primaryPath}: ${String(e)}`;
        set({
          ...initialState(config),
          configPath: primaryPath,
          rawText: sameWorkspace ? get().rawText : null,
          status: "error",
          writable: false,
          error,
        });
        return;
      }

      if (seq !== loadSeq) return;
      if (!found) {
        const config = createDefaultConfig();
        applyTextFormats(config);
        set({
          ...initialState(config),
          configPath: primaryPath,
          rawText: null,
          status: "missing",
          writable: true,
          error: null,
        });
        return;
      }

      const text = found.text;
      try {
        const config = parseConfig(text);
        applyTextFormats(config);
        set({
          ...initialState(config),
          configPath: primaryPath,
          rawText: text,
          status: "ready",
          writable: true,
          error: null,
        });
      } catch (e) {
        const config = sameWorkspace ? get().config : createDefaultConfig();
        if (!sameWorkspace) applyTextFormats(config);
        set({
          ...initialState(config),
          configPath: primaryPath,
          rawText: text,
          status: "error",
          writable: false,
          error: `Ошибка конфига ${found.path}: ${String(e)}`,
        });
      }
    }

    return {
      ...initialState(),
      configPath: null,
      rawText: null,
      status: "idle",
      writable: false,
      error: null,

      loadForWorkspace: async (workspaceFilePath) => {
        if (!workspaceFilePath) {
          loadSeq++;
          const config = createDefaultConfig();
          applyTextFormats(config);
          set({
            ...initialState(config),
            configPath: null,
            rawText: null,
            status: "idle",
            writable: false,
            error: null,
          });
          return;
        }
        let slug = "default";
        if (io.getSlug) {
          try {
            slug = await io.getSlug();
          } catch {
            slug = "default";
          }
        }
        const paths = configPathsForWorkspace(workspaceFilePath, slug);
        lastLoad = {
          primary: paths.primary,
          primaryCandidates: paths.primaryCandidates,
          legacyCandidates: paths.legacyCandidates,
        };
        await load(lastLoad.primary, lastLoad.primaryCandidates, lastLoad.legacyCandidates);
      },

      reload: async () => {
        const {configPath} = get();
        if (!configPath || !lastLoad) return;
        await load(configPath, lastLoad.primaryCandidates, lastLoad.legacyCandidates);
      },

      setSelectedModel: async (id) => {
        const {config} = get();
        if (!(id in config.llm.models)) {
          return {ok: false, error: `Модель "${id}" не найдена`};
        }
        if (config.llm.defaultModel === id) return {ok: true};
        return persist({...config, llm: {...config.llm, defaultModel: id}});
      },

      addModel: async (id, model) => {
        const trimmedId = id.trim();
        try {
          validateModelConfig(trimmedId, model);
        } catch (e) {
          return {ok: false, error: String(e)};
        }
        const {config} = get();
        if (trimmedId in config.llm.models) {
          return {ok: false, error: `Модель "${trimmedId}" уже существует`};
        }
        const models = {...config.llm.models, [trimmedId]: runtimeModelToConfigModel(model)};
        const defaultModel = config.llm.defaultModel || trimmedId;
        return persist({...config, llm: {...config.llm, models, defaultModel}});
      },

      updateModel: async (id, model) => {
        const trimmedId = id.trim();
        const {config} = get();
        if (!(trimmedId in config.llm.models)) {
          return {ok: false, error: `Модель "${trimmedId}" не найдена`};
        }
        try {
          validateModelConfig(trimmedId, model);
        } catch (e) {
          return {ok: false, error: String(e)};
        }
        const models = {
          ...config.llm.models,
          [trimmedId]: runtimeModelToConfigModel(model),
        };
        return persist({...config, llm: {...config.llm, models}});
      },

      removeModel: async (id) => {
        const {config} = get();
        if (!(id in config.llm.models)) {
          return {ok: false, error: `Модель "${id}" не найдена`};
        }
        const models = {...config.llm.models};
        delete models[id];
        const defaultModel =
          config.llm.defaultModel === id
            ? (Object.keys(models)[0] ?? "")
            : config.llm.defaultModel;
        return persist({...config, llm: {...config.llm, models, defaultModel}});
      },

      updateRequest: async (patch) => {
        const {config} = get();
        const next = llmRuntimeRequest(config);
        return persist({
          ...config,
          retry: {
            maxAttempts: patch.retries ?? next.retries,
            delaySeconds:
              patch.retryBackoffMs !== undefined
                ? patch.retryBackoffMs / 1000
                : config.retry.delaySeconds,
          },
        });
      },

      updateAppSettings: async (patch) => {
        const {config} = get();
        const assistant = patch.assistant;
        const filesPatch = patch.files;
        return persist({
          ...config,
          app: {
            editor: {...config.app.editor, ...patch.editor},
            files: {
              ...config.app.files,
              ...(filesPatch?.hidden !== undefined ? {hidden: filesPatch.hidden} : {}),
              ...(filesPatch?.text
                ? {text: {...config.app.files.text, ...filesPatch.text}}
                : {}),
            },
            assistant: {
              ...config.app.assistant,
              ...(assistant
                ? {
                    ...assistant,
                    context: {...config.app.assistant.context, ...assistant.context},
                    writes: {...config.app.assistant.writes, ...assistant.writes},
                    masking: {...config.app.assistant.masking, ...assistant.masking},
                    audit: {...config.app.assistant.audit, ...assistant.audit},
                  }
                : {}),
            },
          },
        });
      },

      getSelectedModel: () => {
        const {models, selectedModel} = get();
        return models[selectedModel] ?? null;
      },

      clearError: () => set({error: null}),
    };
  });
}

export const useConfigStore = createConfigStore();
